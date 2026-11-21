import { useTheme } from "next-themes";
import { Toaster as Sonner, type ToasterProps } from "sonner";

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme();

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      style={
        {
          // Tailwind v4 names these tokens `--color-*`. Pointing at `--popover`
          // resolved to nothing, which made every toast transparent and unreadable.
          "--normal-bg": "var(--color-popover)",
          "--normal-text": "var(--color-popover-foreground)",
          "--normal-border": "var(--color-border)",
        } as React.CSSProperties
      }
      toastOptions={{ style: { background: "var(--color-popover)", opacity: 1 } }}
      {...props}
    />
  );
};

export { Toaster };
