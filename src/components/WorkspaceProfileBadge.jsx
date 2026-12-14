import { auth } from "../services/firebase";
import { getWorkspaceRoleLabel } from "../utils/userRole";
import "../styles/WorkspaceProfileBadge.css";

function WorkspaceProfileBadge({ user, role }) {
  const name = user?.email?.trim()
    || auth.currentUser?.email?.trim()
    || user?.displayName?.trim()
    || auth.currentUser?.displayName?.trim()
    || "";
  const roleLabel = getWorkspaceRoleLabel(role) || "Café Staff";

  return (
    <div
      className="workspace-profile-badge"
      role="group"
      aria-label={name ? `${name}, ${roleLabel}` : roleLabel}
    >
      <span className="workspace-profile-badge-avatar" aria-hidden="true">
        {name.slice(0, 1).toUpperCase()}
      </span>
      <span className="workspace-profile-badge-copy">
        <strong>{name}</strong>
        <small>{roleLabel}</small>
      </span>
    </div>
  );
}

export default WorkspaceProfileBadge;
