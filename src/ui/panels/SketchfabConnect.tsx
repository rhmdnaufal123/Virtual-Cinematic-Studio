import { useCallback, useEffect, useState } from 'react';
import { useEditor } from '@/app/store';
import { SketchfabAccount, type SketchfabRoute } from '@/assets/providers/SketchfabAccount';
import { Cloud } from '@/project/CloudClient';
import { Button, cx } from '../components/ui';
import { Icon } from '../components/Icon';

const TOKEN_PAGE = 'https://sketchfab.com/settings/password';

/**
 * "Connect your Sketchfab account": the user pastes their personal API token, the app checks it
 * with Sketchfab and keeps it on this device or (signed in to the backend) encrypted on the server.
 */
export function SketchfabConnect({ onChange }: { onChange?: () => void }) {
  const [route, setRoute] = useState<SketchfabRoute | null>(null);
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState('');
  const [show, setShow] = useState(false);
  const [where, setWhere] = useState<'device' | 'cloud'>('device');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const signedIn = !!Cloud.token();

  const refresh = useCallback(async () => {
    const r = await SketchfabAccount.route();
    setRoute(r);
    if (r.via === 'none' || r.via === 'server') setOpen(r.via === 'none');
  }, []);
  useEffect(() => {
    void refresh();
    setWhere(Cloud.token() ? 'cloud' : 'device');
  }, [refresh]);

  const connect = async () => {
    setBusy(true);
    setErr(null);
    try {
      const u = where === 'cloud' ? await SketchfabAccount.connectCloud(token) : await SketchfabAccount.connectDevice(token);
      setToken('');
      setOpen(false);
      useEditor.getState().toast(`Sketchfab connected as ${u.displayName}`, 'success');
      await refresh();
      onChange?.();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    if (!route) return;
    setBusy(true);
    try {
      if (route.via === 'cloud') await SketchfabAccount.disconnectCloud();
      else SketchfabAccount.disconnectDevice();
      useEditor.getState().toast('Sketchfab account disconnected', 'info');
      await refresh();
      onChange?.();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const connected = route?.via === 'device' || route?.via === 'cloud';
  const user = connected ? route.user : null;

  return (
    <div className="rounded-md border border-ink-700 bg-ink-900 p-2 text-[11px]" data-testid="sketchfab-connect">
      <div className="flex items-center gap-1.5">
        <span className={cx('h-2 w-2 shrink-0 rounded-full', connected || route?.via === 'server' ? 'bg-emerald-400' : 'bg-amber-400')} />
        <div className="min-w-0 flex-1">
          <div className="font-semibold">Sketchfab account</div>
          <div className="text-[10px] leading-4 text-ink-400">
            {!route && 'Checking…'}
            {connected && `Connected as ${user?.displayName ?? 'your account'}${user?.username ? ` (@${user.username})` : ''} · ${route.via === 'cloud' ? 'saved encrypted in your cloud account' : 'saved on this device'}`}
            {route?.via === 'server' && 'Downloads use the server’s account'}
            {route?.via === 'none' && 'Not connected — search works, download needs your account'}
          </div>
        </div>
        {connected ? (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void disconnect()}>
            Disconnect
          </Button>
        ) : (
          !open && (
            <Button size="sm" onClick={() => setOpen(true)}>
              Connect
            </Button>
          )
        )}
      </div>

      {open && !connected && (
        <form
          className="mt-2 space-y-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            void connect();
          }}
        >
          <ol className="list-decimal space-y-0.5 pl-4 text-[10px] leading-4 text-ink-300">
            <li>
              Sign in on Sketchfab and open{' '}
              <a href={TOKEN_PAGE} target="_blank" rel="noreferrer noopener" className="text-accent hover:underline">
                Settings → Password &amp; API
              </a>
              .
            </li>
            <li>Copy your <b>API token</b> and paste it here.</li>
          </ol>
          <div className="flex gap-1">
            <input
              aria-label="Sketchfab API token"
              type={show ? 'text' : 'password'}
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Paste API token"
              className="h-8 min-w-0 flex-1 rounded-md border border-ink-600 bg-ink-800 px-2 font-mono text-[11px] outline-none focus:border-accent"
            />
            <button type="button" className="rounded-md border border-ink-600 px-2 text-ink-300" onClick={() => setShow((s) => !s)} title={show ? 'Hide token' : 'Show token'}>
              <Icon name={show ? 'eyeoff' : 'eye'} size={14} />
            </button>
          </div>
          {signedIn && (
            <div className="flex gap-3 text-[10px] text-ink-300">
              <label className="flex items-center gap-1">
                <input type="radio" checked={where === 'cloud'} onChange={() => setWhere('cloud')} /> Save in my cloud account (encrypted)
              </label>
              <label className="flex items-center gap-1">
                <input type="radio" checked={where === 'device'} onChange={() => setWhere('device')} /> This device only
              </label>
            </div>
          )}
          <p className="text-[10px] leading-4 text-ink-400">
            {where === 'cloud'
              ? 'The token is checked by the backend, stored encrypted with your account and never sent back to the browser.'
              : 'The token stays in this browser and is only sent to api.sketchfab.com. Disconnect when you are done on a shared device.'}{' '}
            Downloads count against your Sketchfab account; respect each model’s licence.
          </p>
          {err && <div className="rounded bg-red-500/10 p-1.5 text-[10px] text-red-200">{err}</div>}
          <div className="flex gap-1">
            <Button type="submit" variant="primary" size="sm" className="flex-1" disabled={busy || token.trim().length < 20}>
              {busy ? 'Checking…' : 'Connect'}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
