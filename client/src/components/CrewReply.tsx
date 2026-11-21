// The reply, in the shape the planning mockup specifies.
//
// The crew already writes a good answer; it was being rendered as one undifferentiated
// block of markdown, so the verdict, the evidence and the recommendation all had the same
// weight and the owner had to read to the end to find out what to do.
//
// Same words, three jobs, three weights:
//
//   VERDICT   the first sentence, at 15px , the answer, before any working
//   FINDINGS  the bullets, each with a dot, the evidence, scannable
//   SO        the closing line, boxed     , what I would actually do
//
// Nothing here invents content. If the reply has no bullets it renders as prose and the
// card simply carries less; a slot that has nothing to show does not appear. That is the
// "a slot has to earn its place" rule from the mockup, applied to text we already have.

import { Streamdown } from "streamdown";
import { splitReply } from "./replySplit";
import { docLinksOnThisHost } from "@/lib/docLinks";

export default function CrewReply({ markdown }: { markdown: string }) {
  // A document link in the text opens on this server, not the one that drafted it.
  const { verdict, body, so } = splitReply(docLinksOnThisHost(markdown));
  if (!verdict && !body && !so) return null;

  return (
    <div>
      {verdict && (
        <div className="text-[15px] leading-snug font-semibold text-foreground [&_strong]:text-primary">
          <Streamdown>{verdict}</Streamdown>
        </div>
      )}

      {body && (
        <div
          className={`text-sm leading-relaxed text-muted-foreground ${verdict ? "mt-2.5" : ""}
            [&_strong]:text-foreground [&_strong]:font-semibold
            [&_ul]:mt-1 [&_ul]:space-y-1.5 [&_ul]:list-none [&_ul]:pl-0
            [&_ul>li]:relative [&_ul>li]:pl-4
            [&_ul>li]:before:absolute [&_ul>li]:before:left-0.5 [&_ul>li]:before:top-[0.55em]
            [&_ul>li]:before:h-1 [&_ul>li]:before:w-1 [&_ul>li]:before:rounded-full [&_ul>li]:before:bg-primary
            [&_ol]:mt-1 [&_ol]:space-y-1.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol>li]:pl-1
            [&_p]:mt-2 [&_p:first-child]:mt-0`}
        >
          <Streamdown>{body}</Streamdown>
        </div>
      )}

      {so && (
        <div className="mt-3 rounded-lg border border-primary/25 bg-primary/[0.07] px-3 py-2 text-[13.5px] leading-relaxed text-foreground [&_strong]:font-semibold">
          <Streamdown>{so}</Streamdown>
        </div>
      )}
    </div>
  );
}
