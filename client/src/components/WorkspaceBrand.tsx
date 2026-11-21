import { useEffect, useState } from "react";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import { useLocation } from "wouter";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { industryTheme } from "@/lib/industryTheme";
import { Settings2, Loader2, ChevronRight, ChevronsUpDown, Check, Pencil } from "lucide-react";

function initials(name?: string | null) {
  return (name || "").split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join("").toUpperCase() || "•";
}

/** The brand tile, the logo image (auto: uploaded logo or the Google Places photo)
 *  with the business's initials if it's missing or fails to load. */
function BrandTile({ size, logoSrc, label, rounded = "rounded-lg" }: { size: number; logoSrc?: string | null; label: string; rounded?: string }) {
  const [ok, setOk] = useState(true);
  useEffect(() => { setOk(true); }, [logoSrc]);
  return (
    <span
      className={`${rounded} flex items-center justify-center shrink-0 overflow-hidden bg-primary text-primary-foreground font-bold`}
      style={{ height: size, width: size, fontSize: Math.round(size * 0.4) }}
    >
      {logoSrc && ok
        ? <img src={logoSrc} alt="" className="h-full w-full object-cover" onError={() => setOk(false)} />
        : initials(label)}
    </span>
  );
}

/** The sidebar brand: the business's logo + name. Click to drop down a compact
 *  workspace menu (rename inline, jump to settings), like a profile menu in any app. */
export function WorkspaceBrand() {
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();
  const business = trpc.business.getMine.useQuery();
  const biz = business.data;
  const theme = industryTheme(biz?.industry);

  // Logo is automatic, uploaded logo, else the Google Places photo. No manual URLs.
  const logo = biz?.logoUrl || biz?.googlePhotoUrl || null;
  const name = biz?.name || "Your Business";

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState("");
  useEffect(() => { if (biz) setEditName(biz.name || ""); }, [biz?.id]);
  useEffect(() => { if (!open) setEditing(false); }, [open]);

  const update = trpc.business.update.useMutation({
    onSuccess: () => { utils.business.getMine.invalidate(); toast.success("Workspace renamed"); setEditing(false); },
    onError: (e) => toast.error(e.message),
  });
  const saveName = () => {
    const v = editName.trim();
    if (v && v !== name) update.mutate({ name: v });
    else setEditing(false);
  };

  const menuItem = "flex items-center gap-2.5 w-full rounded-md px-2.5 py-2 text-sm hover:bg-muted transition-colors";

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          className="flex items-center gap-2 min-w-0 rounded-md px-1 py-0.5 hover:bg-sidebar-accent transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          title="Workspace"
        >
          <BrandTile size={24} logoSrc={logo} label={name} rounded="rounded-md" />
          <span className="font-bold text-sidebar-foreground tracking-tight truncate text-sm">{name}</span>
          <ChevronsUpDown className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
        </button>
      </PopoverTrigger>

      <PopoverContent align="start" sideOffset={6} className="w-72 p-0 overflow-hidden">
        {/* Identity, logo (auto) + name (inline-editable) + business type */}
        <div className="flex items-center gap-3 p-3 border-b border-border">
          <BrandTile size={40} logoSrc={logo} label={name} />
          <div className="min-w-0 flex-1">
            {editing ? (
              <div className="flex items-center gap-1.5">
                <Input
                  autoFocus value={editName} onChange={(e) => setEditName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") saveName(); if (e.key === "Escape") setEditing(false); }}
                  className="h-8 text-sm"
                />
                <Button size="icon" className="h-8 w-8 shrink-0" disabled={update.isPending || !editName.trim()} onClick={saveName}>
                  {update.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                </Button>
              </div>
            ) : (
              <>
                <p className="font-semibold truncate leading-tight">{name}</p>
                <p className="text-xs text-muted-foreground truncate">{theme.label}</p>
              </>
            )}
          </div>
        </div>

        {/* Actions */}
        <div className="p-1.5">
          {!editing && (
            <button className={menuItem} onClick={() => setEditing(true)}>
              <Pencil className="w-4 h-4 text-muted-foreground" />
              <span className="flex-1 text-left">Rename workspace</span>
            </button>
          )}
          <button className={menuItem} onClick={() => { setOpen(false); navigate("/settings"); }}>
            <Settings2 className="w-4 h-4 text-muted-foreground" />
            <span className="flex-1 text-left">Workspace settings</span>
            <ChevronRight className="w-4 h-4 text-muted-foreground" />
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
