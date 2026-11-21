/**
 * The landing page of a self-hosted Cram: what it is, and the way in.
 * Self-contained: every colour and class lives under `.crh` in the style block below.
 */
import { useEffect } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@/_core/hooks/useAuth";

const CSS = `
.crh{min-height:100vh;background:#1a1a19;color:#f5f4ef;font:16px/1.6 Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}
.crh *{box-sizing:border-box}
.crh .wrap{max-width:860px;margin:0 auto;padding:0 24px}
.crh .nav{display:flex;align-items:center;justify-content:space-between;padding:18px 0}
.crh .logo{font-weight:700;font-size:18px;letter-spacing:-.01em}
.crh .btn{font:inherit;display:inline-flex;align-items:center;border-radius:11px;padding:10px 18px;border:1px solid #45443f;background:#262624;color:#f5f4ef;font-size:15px;font-weight:500;cursor:pointer}
.crh .btn.p{background:#f5f4ef;color:#141413;border-color:transparent;font-weight:600}
.crh h1{font-size:44px;line-height:1.08;letter-spacing:-.03em;margin:56px 0 16px;font-weight:600}
.crh p.lead{font-size:19px;color:#b8b5ac;margin:0 0 28px;max-width:640px}
.crh ul{list-style:none;padding:0;margin:40px 0;display:grid;gap:12px}
.crh li{background:#232321;border:1px solid #33332f;border-radius:14px;padding:16px 18px}
.crh li b{display:block;margin-bottom:2px}
.crh li span{color:#b8b5ac;font-size:15px}
.crh .foot{color:#87847c;font-size:13px;padding:24px 0 48px}
@media (max-width:640px){.crh h1{font-size:32px;margin-top:32px}}
`;

const POINTS: Array<[string, string]> = [
  ["Messy files in", "Upload PDFs and spreadsheets. Cram reads them and pulls out people, companies, places and values."],
  ["Typed records", "Every value lands in a real field with its unit, its basis and the words it came from. Records are linked to each other."],
  ["Answers from stored facts", "Ask in plain language. Answers come from what is on file, with the source named."],
  ["Actions wait for your yes", "Cram drafts letters, fills your own forms and prepares messages. Nothing is sent until you approve it."],
];

export default function Home() {
  const { user } = useAuth();
  const [, go] = useLocation();
  useEffect(() => {
    document.title = "Cram: the CRM you talk to";
  }, []);
  const enter = () => go(user ? "/app" : "/signin");
  return (
    <div className="crh">
      <style>{CSS}</style>
      <div className="wrap">
        <div className="nav">
          <div className="logo">Cram</div>
          <button className="btn" onClick={enter}>{user ? "Open the app" : "Sign in"}</button>
        </div>
        <h1>The CRM you talk to.</h1>
        <p className="lead">
          Open source, MIT licensed, and yours to run. Proven with realtors, built as a general tool with industry modules on top.
        </p>
        <button className="btn p" onClick={enter}>{user ? "Open the app" : "Sign in to the demo"}</button>
        <ul>
          {POINTS.map(([title, text]) => (
            <li key={title}><b>{title}</b><span>{text}</span></li>
          ))}
        </ul>
        <div className="foot">This is a self-hosted copy of Cram. The demo account and its data are made up.</div>
      </div>
    </div>
  );
}
