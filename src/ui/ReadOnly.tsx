import { USERS } from '../ops/model';
import { PERMISSIONS, type Permission } from '../ops/state';
import { useWs } from './ctx';

/** Shown when someone views a page whose actions belong to another role. */
export function ReadOnlyNote({ permission }: { permission: Permission }) {
  const ws = useWs();
  if (ws.allowed(permission)) return null;
  const who = PERMISSIONS[permission].roles.map((r) => USERS[r].title).join(' or ');
  return (
    <p className="readonly" role="note">
      <strong>View only.</strong> You are signed in as {ws.user.title}. Only a {who} can act here (role-based access).
    </p>
  );
}
