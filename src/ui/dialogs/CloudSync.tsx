import { useEffect, useState } from 'react';
import { useEditor } from '@/app/store';
import { Cloud, type CloudProject, type CloudUser } from '@/project/CloudClient';
import { backendHealth, type BackendHealth } from '@/assets/providers/net';
import { Button, TextField } from '../components/ui';

const S = () => useEditor.getState();

/** Account login + push/pull of projects to the companion backend. */
export function CloudSync() {
  const [health, setHealth] = useState<BackendHealth | null | undefined>(undefined);
  const [user, setUser] = useState<CloudUser | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [list, setList] = useState<CloudProject[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const project = useEditor((s) => s.project);
  const refresh = () => void Cloud.list().then(setList).catch((e) => setErr(e.message));
  useEffect(() => {
    void backendHealth(true).then((h) => {
      setHealth(h);
      if (h?.auth && Cloud.token())
        Cloud.me()
          .then((u) => {
            setUser(u);
            refresh();
          })
          .catch(() => Cloud.logout());
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setErr(null);
    try {
      await fn();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  if (health === undefined) return <div className="text-ink-400">Checking backend…</div>;
  if (!health?.auth)
    return (
      <div className="space-y-2 text-ink-300">
        <p>Cloud sync needs the companion backend (Node.js, in <code>server/</code>). It is not reachable from this page.</p>
        <p className="text-ink-400">
          Start it with <code className="rounded bg-ink-800 px-1">npm run server</code> next to <code className="rounded bg-ink-800 px-1">npm run dev</code> (or deploy it behind the same origin under <code>/api</code>). See docs/BACKEND.md. Local projects keep working offline in IndexedDB.
        </p>
      </div>
    );
  if (!user)
    return (
      <form
        className="max-w-sm space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run('login', async () => {
            setUser(await Cloud.login(email, password));
            refresh();
          });
        }}
      >
        <TextField value={email} onChange={setEmail} placeholder="Email" />
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password (min 8 characters)" className="h-8 w-full rounded-md border border-ink-600 bg-ink-900 px-2 text-[12px] outline-none focus:border-accent" autoComplete="current-password" />
        <div className="flex gap-2">
          <Button type="submit" variant="primary" disabled={!!busy}>
            Sign in
          </Button>
          <Button
            disabled={!!busy}
            onClick={() =>
              void run('register', async () => {
                setUser(await Cloud.login(email, password, true));
                refresh();
              })
            }
          >
            Create account
          </Button>
        </div>
        {err && <div className="text-red-300">{err}</div>}
      </form>
    );
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        Signed in as <b>{user.email}</b>
        <Button size="sm" onClick={() => (Cloud.logout(), setUser(null))}>
          Sign out
        </Button>
      </div>
      <Button variant="primary" disabled={!!busy} onClick={() => void run('push', async () => (await Cloud.push(project, setBusy), S().toast('Project uploaded', 'success'), refresh()))}>
        Upload “{project.name}”
      </Button>
      {busy && <div className="text-ink-400">{busy}…</div>}
      {err && <div className="text-red-300">{err}</div>}
      <div className="space-y-1">
        {list.map((p) => (
          <div key={p.id} className="flex items-center gap-2 rounded border border-ink-700 bg-ink-800 p-2">
            <div className="flex-1">
              <div className="font-medium">{p.name}</div>
              <div className="text-[10px] text-ink-400">
                {new Date(p.updatedAt).toLocaleString()} · {p.sizeBytes < 1048576 ? `${Math.max(1, Math.round(p.sizeBytes / 1024))} KB` : `${(p.sizeBytes / 1048576).toFixed(1)} MB`} · {p.assetIds.length} assets
              </div>
            </div>
            <Button
              size="sm"
              disabled={!!busy}
              onClick={() =>
                void run('pull', async () => {
                  const doc = await Cloud.pull(p.id, setBusy);
                  S().loadProject(doc);
                  S().markSaved();
                  S().toast(`Opened ${doc.name} from cloud`, 'success');
                })
              }
            >
              Open
            </Button>
            <Button size="sm" variant="danger" disabled={!!busy} onClick={() => confirm(`Delete “${p.name}” from the server?`) && void run('delete', async () => (await Cloud.remove(p.id), refresh()))}>
              Delete
            </Button>
          </div>
        ))}
        {!list.length && <div className="text-ink-400">No projects on the server yet.</div>}
      </div>
    </div>
  );
}
