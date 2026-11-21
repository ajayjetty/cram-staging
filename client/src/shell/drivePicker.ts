/**
 * GOOGLE DRIVE: HIS FILES READ AS IF UPLOADED (New feature 85). Google's own file picker, with the
 * drive.file scope: the app sees only the files he ticks. Each one is fetched in the browser with
 * his short-lived token and handed to the same upload the chat uses, so it is read exactly as a
 * dropped file is (an export into ranking, a lease into lease terms). A Google Doc, Sheet or Slides
 * file is fetched as Word, Excel or PDF. Nothing is kept of the token.
 *
 * Needs, on our Google Cloud app: the Picker API and the Drive API enabled, the drive.file scope on
 * the consent screen, a browser key (GOOGLE_PICKER_API_KEY) and the project number
 * (GOOGLE_CLOUD_PROJECT_NUMBER). Without them the Connections row says "coming".
 */
type Picked = { id: string; name: string; mimeType: string };
type Gapi = { load: (lib: string, cb: () => void) => void };
type PickerNs = {
  PickerBuilder: new () => {
    addView: (v: unknown) => unknown; setOAuthToken: (t: string) => unknown; setDeveloperKey: (k: string) => unknown; setAppId: (a: string) => unknown;
    enableFeature: (f: unknown) => unknown; setCallback: (cb: (d: Record<string, unknown>) => void) => unknown; build: () => { setVisible: (v: boolean) => void };
  };
  DocsView: new () => { setIncludeFolders: (b: boolean) => unknown; setSelectFolderEnabled: (b: boolean) => unknown };
  Feature: { MULTISELECT_ENABLED: unknown };
  Action: { PICKED: string; CANCEL: string };
  Response: { ACTION: string; DOCUMENTS: string };
  Document: { ID: string; NAME: string; MIME_TYPE: string };
};
/** Google's scripts on the page, read without declaring a global (the maps component declares its own). */
type GoogleNs = { picker?: PickerNs; accounts?: { oauth2?: { initTokenClient: (o: { client_id: string; scope: string; callback: (r: { access_token?: string; error?: string }) => void }) => { requestAccessToken: () => void } } } };
const g = () => window as unknown as { gapi?: Gapi; google?: GoogleNs };

const SCOPE = "https://www.googleapis.com/auth/drive.file";
/** A Google Doc, Sheet or Slides file has no bytes of its own: it is exported as what the reader takes. */
const EXPORT_AS: Record<string, { mime: string; ext: string }> = {
  "application/vnd.google-apps.document": { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ext: "docx" },
  "application/vnd.google-apps.spreadsheet": { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ext: "xlsx" },
  "application/vnd.google-apps.presentation": { mime: "application/pdf", ext: "pdf" },
};

const loaded = new Map<string, Promise<void>>();
function script(src: string): Promise<void> {
  if (!loaded.has(src)) {
    loaded.set(src, new Promise((done, fail) => {
      const el = document.createElement("script");
      el.src = src; el.async = true; el.onload = () => done(); el.onerror = () => fail(new Error("Google Drive would not open. Try again in a moment."));
      document.head.appendChild(el);
    }));
  }
  return loaded.get(src)!;
}

async function token(clientId: string): Promise<string> {
  await script("https://accounts.google.com/gsi/client");
  return new Promise((done, fail) => {
    const client = g().google?.accounts?.oauth2?.initTokenClient({ client_id: clientId, scope: SCOPE, callback: (r) => (r.access_token ? done(r.access_token) : fail(new Error("Google did not allow it. Try again, and say Allow when it asks."))) });
    if (!client) fail(new Error("Google's sign-in would not open. Try again in a moment.")); else client.requestAccessToken();
  });
}

async function pick(cfg: { apiKey: string; appId: string }, accessToken: string): Promise<Picked[]> {
  await script("https://apis.google.com/js/api.js");
  await new Promise<void>((done) => g().gapi!.load("picker", () => done()));
  const p = g().google!.picker!;
  return new Promise((done) => {
    const view = new p.DocsView();
    view.setIncludeFolders(true);
    view.setSelectFolderEnabled(false);
    const b = new p.PickerBuilder();
    b.addView(view); b.enableFeature(p.Feature.MULTISELECT_ENABLED); b.setOAuthToken(accessToken); b.setDeveloperKey(cfg.apiKey); b.setAppId(cfg.appId);
    b.setCallback((d) => {
      const action = d[p.Response.ACTION];
      if (action === p.Action.CANCEL) done([]);
      if (action !== p.Action.PICKED) return;
      const docs = (d[p.Response.DOCUMENTS] as Array<Record<string, string>>) ?? [];
      done(docs.map((x) => ({ id: x[p.Document.ID], name: x[p.Document.NAME], mimeType: x[p.Document.MIME_TYPE] })));
    });
    b.build().setVisible(true);
  });
}

/** One picked file's bytes, as a File the uploader takes; a Google Doc is exported first. */
async function fetchOne(f: Picked, accessToken: string): Promise<File> {
  const as = EXPORT_AS[f.mimeType];
  const url = as
    ? `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(f.id)}/export?mimeType=${encodeURIComponent(as.mime)}`
    : `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(f.id)}?alt=media`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) throw new Error(`${f.name} could not be brought in from Drive`);
  const blob = await res.blob();
  const name = as && !f.name.toLowerCase().endsWith(`.${as.ext}`) ? `${f.name}.${as.ext}` : f.name;
  return new File([blob], name, { type: as?.mime ?? f.mimeType });
}

/** Choose files from his Drive: the files, ready for the uploader, and the ones that could not be fetched. */
export async function chooseFromDrive(cfg: { clientId: string; apiKey: string; appId: string }): Promise<{ files: File[]; failed: string[] }> {
  const accessToken = await token(cfg.clientId);
  const picked = await pick(cfg, accessToken);
  const files: File[] = [];
  const failed: string[] = [];
  for (const f of picked) {
    if (f.mimeType === "application/vnd.google-apps.folder") { failed.push(`${f.name} is a folder: choose the files inside it`); continue; }
    try { files.push(await fetchOne(f, accessToken)); } catch (e) { failed.push(e instanceof Error ? e.message : `${f.name} could not be brought in from Drive`); }
  }
  return { files, failed };
}
