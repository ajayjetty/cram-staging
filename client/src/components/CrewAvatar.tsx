import type { CrewMember } from "@shared/crew";

/**
 * The face of an AI employee, a gradient disc with their initial.
 * Self-contained (no image assets) so it renders instantly everywhere:
 * sidebar, feed, approvals, Team page.
 */
export function CrewAvatar({
  member,
  size = 32,
  className = "",
}: {
  member: CrewMember;
  size?: number;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center justify-center rounded-full font-semibold text-white select-none shrink-0 ${className}`}
      style={{
        width: size,
        height: size,
        fontSize: Math.max(10, Math.round(size * 0.42)),
        background: `linear-gradient(135deg, ${member.gradient[0]}, ${member.gradient[1]})`,
      }}
      aria-label={`${member.name}, ${member.role}`}
    >
      {member.name.charAt(0)}
    </span>
  );
}
