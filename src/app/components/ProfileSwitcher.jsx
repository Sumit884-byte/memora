import { useState } from 'react';
import { LockIcon, UnlockIcon, UserPlusIcon, Trash2Icon, UsersIcon, KeyRoundIcon, XIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { verifyPin, updateProfilePin } from '@/storage/profiles.js';
import { useApp } from '../store.jsx';

export function ProfileSwitcher() {
  const { profiles, activeProfile, switchProfile, addProfile, deleteProfile, refreshProfiles } = useApp();
  const [open, setOpen] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState('student');
  const [newPin, setNewPin] = useState('');
  const [error, setError] = useState('');

  // PIN unlock prompt
  const [pinTarget, setPinTarget] = useState(null);
  const [pinValue, setPinValue] = useState('');
  const [pinError, setPinError] = useState('');

  // PIN edit prompt
  const [editPinTarget, setEditPinTarget] = useState(null);
  const [editPinValue, setEditPinValue] = useState('');

  const handleSelect = async (p) => {
    setError('');
    if (p.id === activeProfile?.id) {
      setOpen(false);
      return;
    }
    if (p.pinHash) {
      setPinTarget(p);
      setPinValue('');
      setPinError('');
    } else {
      await switchProfile(p.id);
      setOpen(false);
    }
  };

  const handlePinDigit = async (digit) => {
    if (!pinTarget) return;
    if (digit === 'back') { setPinValue((v) => v.slice(0, -1)); setPinError(''); return; }
    if (digit === 'clear') { setPinValue(''); setPinError(''); return; }
    const nextVal = (pinValue + digit).slice(0, 4);
    setPinValue(nextVal);
    setPinError('');
    if (nextVal.length === 4) {
      const ok = await verifyPin(pinTarget, nextVal);
      if (ok) {
        const target = pinTarget;
        setPinTarget(null);
        setPinValue('');
        await switchProfile(target.id);
        setOpen(false);
      } else {
        setPinError('Incorrect 4-digit PIN.');
        setPinValue('');
      }
    }
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const created = await addProfile({ name: newName, role: newRole, pin: newPin });
      setNewName('');
      setNewPin('');
      setShowAdd(false);
      await switchProfile(created.id);
      setOpen(false);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSavePin = async (e) => {
    e.preventDefault();
    if (!editPinTarget) return;
    try {
      await updateProfilePin(editPinTarget.id, editPinValue);
      await refreshProfiles();
      setEditPinTarget(null);
      setEditPinValue('');
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-9 gap-2 whitespace-nowrap shrink-0"
        onClick={() => { setOpen(true); setError(''); }}
        aria-label="Switch learner profile"
      >
        <span
          className="flex size-5 items-center justify-center rounded-full text-[10px] font-bold text-white"
          style={{ backgroundColor: activeProfile?.color ?? '#0f766e' }}
          aria-hidden="true"
        >
          {activeProfile?.initials ?? 'L1'}
        </span>
        <span className="max-w-[90px] truncate">{activeProfile?.name ?? 'Profiles'}</span>
      </Button>

      {open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label="Shared device profiles">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-xl border bg-popover p-6 text-popover-foreground shadow-xl space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 font-serif text-xl font-semibold">
                  <UsersIcon className="size-5 text-primary" aria-hidden="true" />
                  Shared device profiles
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  No accounts or server. Each learner’s progress lives in its own isolated IndexedDB database.
                </p>
              </div>
              <Button type="button" variant="ghost" size="icon" onClick={() => { setOpen(false); setPinTarget(null); setEditPinTarget(null); }} aria-label="Close">
                <XIcon className="size-4" />
              </Button>
            </div>

            {error ? <p className="text-sm text-destructive">{error}</p> : null}

            {pinTarget ? (
              <div className="space-y-4">
                <div className="text-center">
                  <p className="font-medium">Enter 4-digit PIN for {pinTarget.name}</p>
                  <div className="mt-3 flex justify-center gap-2">
                    {[0, 1, 2, 3].map((i) => (
                      <span key={i} className="flex h-11 w-10 items-center justify-center rounded-md border text-lg font-mono">
                        {i < pinValue.length ? '•' : ''}
                      </span>
                    ))}
                  </div>
                  {pinError ? <p className="mt-2 text-xs text-destructive">{pinError}</p> : null}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'back'].map((k) => (
                    <Button key={k} type="button" variant="outline" className="h-11" onClick={() => handlePinDigit(k)}>
                      {k === 'clear' ? 'Clear' : k === 'back' ? 'Del' : k}
                    </Button>
                  ))}
                </div>
                <Button type="button" variant="ghost" className="w-full" onClick={() => setPinTarget(null)}>
                  Back to profiles
                </Button>
              </div>
            ) : editPinTarget ? (
              <form onSubmit={handleSavePin} className="space-y-4">
                <p className="text-sm font-medium">Set or clear 4-digit PIN for {editPinTarget.name}</p>
                <Input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  placeholder="4 digits (leave blank to remove PIN)"
                  value={editPinValue}
                  onChange={(e) => setEditPinValue(e.target.value.replace(/\D/g, '').slice(0, 4))}
                />
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="ghost" onClick={() => setEditPinTarget(null)}>Cancel</Button>
                  <Button type="submit">Save PIN</Button>
                </div>
              </form>
            ) : (
              <>
                <ul className="divide-y border-y">
                  {profiles.map((p) => {
                    const isActive = p.id === activeProfile?.id;
                    return (
                      <li key={p.id} className="flex items-center justify-between gap-2 py-3">
                        <button
                          type="button"
                          onClick={() => handleSelect(p)}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left"
                        >
                          <span
                            className="flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                            style={{ backgroundColor: p.color }}
                          >
                            {p.initials}
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-semibold">
                              {p.name}{isActive ? ' (active)' : ''}
                            </span>
                            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                              <span className="capitalize">{p.role}</span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono truncate">{p.dbName}</span>
                              <span aria-hidden="true">·</span>
                              {p.pinHash ? <LockIcon className="size-3" /> : <UnlockIcon className="size-3" />}
                            </span>
                          </span>
                        </button>
                        <div className="flex items-center gap-1 shrink-0">
                          <Button type="button" variant="ghost" size="icon" title="Set or remove PIN" onClick={() => { setEditPinTarget(p); setEditPinValue(''); }}>
                            <KeyRoundIcon className="size-4" />
                          </Button>
                          {p.id !== 'default' ? (
                            <Button type="button" variant="ghost" size="icon" className="text-destructive" title="Remove profile" onClick={() => deleteProfile(p.id).catch((err) => setError(err.message))}>
                              <Trash2Icon className="size-4" />
                            </Button>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>

                {showAdd ? (
                  <form onSubmit={handleCreate} className="space-y-3 rounded-lg border p-3">
                    <div className="grid gap-1.5">
                      <Label htmlFor="prof-name">Learner name</Label>
                      <Input id="prof-name" required value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Asha, Desk 2" />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="grid gap-1.5">
                        <Label htmlFor="prof-role">Role</Label>
                        <select
                          id="prof-role"
                          value={newRole}
                          onChange={(e) => setNewRole(e.target.value)}
                          className="h-9 rounded-md border bg-background px-2 text-sm"
                        >
                          <option value="student">Student</option>
                          <option value="teacher">Teacher</option>
                        </select>
                      </div>
                      <div className="grid gap-1.5">
                        <Label htmlFor="prof-pin">Optional 4-digit PIN</Label>
                        <Input
                          id="prof-pin"
                          type="password"
                          inputMode="numeric"
                          maxLength={4}
                          placeholder="None"
                          value={newPin}
                          onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        />
                      </div>
                    </div>
                    <div className="flex justify-end gap-2">
                      <Button type="button" variant="ghost" size="sm" onClick={() => setShowAdd(false)}>Cancel</Button>
                      <Button type="submit" size="sm">Create profile</Button>
                    </div>
                  </form>
                ) : (
                  <Button type="button" className="w-full gap-2" onClick={() => setShowAdd(true)}>
                    <UserPlusIcon className="size-4" />
                    Add learner profile
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}
