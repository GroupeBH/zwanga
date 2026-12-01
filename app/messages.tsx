import { Redirect } from 'expo-router';

// Keep /messages links working as a root-stack alias. Replacing a route inside
// the tab navigator while it mounts can tear down that navigator mid-commit
// (Fabric addViewAt / child already has a parent on Android).
export default function MessagesRedirect() {
  return <Redirect href="/notifications?section=messages" />;
}
