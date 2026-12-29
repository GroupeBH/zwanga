import { useEffect, useRef, useState } from 'react';
import type { ContractProfile, ProApplication, ProCase, ProOffering } from '@/types/proServices';
import { initialProfile } from './documentContract';
import { documentVehicleTypes } from './documentVehicleTypes';

type Source = Pick<ProCase, 'id' | 'application' | 'updatedAt' | 'editMode'>;
type Snapshot = { form: ProApplication; profile?: ContractProfile };
const MAX_AGE = 7 * 24 * 3600_000;
const OPEN_TIMEOUT_MS = 3000;
const queues = new Map<string, Promise<void>>();
function serialize(key: string, op: () => Promise<void>) {
  const next = (queues.get(key) ?? Promise.resolve()).then(op);
  // Keep writes and deletions ordered even if native storage is slow.
  const tail = next.catch(() => undefined);
  queues.set(key, tail);
  void tail.then(() => { if (queues.get(key) === tail) queues.delete(key); });
  return next;
}

// Only the fields the applicant can edit. Never restore consents, price snapshots,
// previews, signatures, file paths or a key from a previous submission.
export function readDocumentDraft(raw: string, version: string, initial: ProApplication,
  offering: ProOffering, source?: Source): Snapshot | undefined {
  let value;
  try { value = JSON.parse(raw); } catch { return; }
  const form = value?.form;
  if (value?.version !== version || !Number.isFinite(value.saved) || value.saved > Date.now() ||
    Date.now() - value.saved > MAX_AGE || !Array.isArray(form?.documents) ||
    !form.documents.every((code: unknown) => typeof code === 'string') ||
    ![form.fullName, form.phone, form.vehicleDescription, form.plate, form.description].every(v => typeof v === 'string')) return;
  const extra = source?.editMode === 'add_documents';
  const fixed = extra ? initial.documents : [];
  const documents = [...new Set<string>([...fixed, ...form.documents.filter((code: string) =>
    offering.documentOptions.some(item => item.code === code))])];
  const type = documentVehicleTypes.find(v => v.code === form.documentVehicleType)?.code;
  const restored: ProApplication = extra
    ? { ...initial, documents, documentVehicleType: initial.documentVehicleType ?? initial.documentPack?.code ?? type }
    : { fullName: form.fullName, phone: form.phone, vehicleDescription: form.vehicleDescription,
        plate: form.plate, description: form.description, documents, documentVehicleType: type };
  if (initial.documentPack && form.packVersion === initial.documentPack.version &&
      initial.documentPack.code === type && JSON.stringify(initial.documents) === JSON.stringify(documents)) {
    restored.documentPack = initial.documentPack;
    restored.documentPackEstimate = initial.documentPackEstimate;
  }
  const result: Snapshot = { form: restored };
  if (offering.intake && value.profile) {
    const profile = initialProfile(restored);
    for (const key of Object.keys(profile) as (keyof ContractProfile)[]) {
      if (typeof value.profile[key] === 'string') profile[key] = value.profile[key];
    }
    if (extra && restored.plate) profile.plate = restored.plate;
    if (extra && restored.vehicleDescription) profile.vehicle = restored.vehicleDescription;
    result.profile = profile;
  }
  return result;
}

export function useDocumentAutosave(userId: string | undefined, offering: ProOffering, source: Source | undefined,
  cancelledId: string | undefined, form: ProApplication, restore: (form: ProApplication) => void, finished: boolean) {
  // The form is keyed by account and case and already pins the catalogue on admission.
  const [scope] = useState(() => ({
    key: userId && offering.code === 'documents' && /^[a-zA-Z0-9_-]+$/.test(userId)
      ? `zwanga.documents.v1.${userId}.${source?.id ?? 'new'}` : undefined,
    version: JSON.stringify([source?.updatedAt, source?.editMode, cancelledId, offering.intake?.version]),
    initial: form, source, offering,
  }));
  const [loading, setLoading] = useState(!!scope.key);
  const [restored, setRestored] = useState(false);
  const [failed, setFailed] = useState(false);
  const [profile, setProfile] = useState<ContractProfile>();
  const files = useRef(new Map<string, string>());
  // Reuse processed photos only inside the same open request, never across
  // accounts, different vehicles or app restarts.
  useEffect(() => {
    const current = files.current;
    return () => {
      if (!current.size) return;
      const paths = [...current.values()];
      current.clear();
      void import('./documentPhoto').then(({ discardDocumentPhoto }) => paths.forEach(uri => void discardDocumentPhoto(uri))).catch(() => undefined);
    };
  }, [form.plate, form.vehicleDescription, form.documentVehicleType, finished]);
  const latest = useRef<(() => void) | undefined>(undefined);
  const saveVersion = useRef(0);
  useEffect(() => {
    const { key, version } = scope;
    if (!key || finished) return;
    let alive = true;
    let cancelRead!: () => void;
    const cancelled = new Promise<null>(resolve => { cancelRead = () => resolve(null); });
    const timer = setTimeout(() => {
      if (!alive) return;
      alive = false;
      cancelRead();
      setFailed(true);
      setLoading(false);
    }, OPEN_TIMEOUT_MS);
    void serialize(key, async () => {
      if (!alive) return;
      // A late read must never overwrite new input or block another opening.
      const store = await Promise.race([import('expo-secure-store'), cancelled]);
      if (!alive || !store) return;
      const raw = await Promise.race([store.getItemAsync(key), cancelled]);
      if (!alive) return;
      if (!raw) return;
      const data = readDocumentDraft(raw, version, scope.initial, scope.offering, scope.source);
      if (!data) { await store.deleteItemAsync(key); return; }
      if (alive) { restore(data.form); setProfile(data.profile); setRestored(true); }
    }).catch(() => { if (alive) setFailed(true); }).finally(() => {
      clearTimeout(timer);
      if (alive) setLoading(false);
    });
    return () => { alive = false; clearTimeout(timer); cancelRead(); latest.current?.(); };
  }, [scope, restore, finished]);

  useEffect(() => {
    const { key, version } = scope;
    if (!key) return;
    if (finished) {
      saveVersion.current++;
      latest.current = undefined;
      void serialize(key, async () => (await import('expo-secure-store')).deleteItemAsync(key)).catch(() => undefined);
      return;
    }
    if (loading || (form === scope.initial && !profile)) return;
    const save = () => {
      latest.current = undefined;
      const { fullName, phone, documents, documentVehicleType, vehicleDescription, plate, description } = form;
      const raw = JSON.stringify({ version, saved: Date.now(), profile, form: { fullName, phone, documents,
        documentVehicleType, vehicleDescription, plate: plate ?? '', description, packVersion: form.documentPack?.version } });
      const revision = ++saveVersion.current;
      void serialize(key, async () => {
        if (revision !== saveVersion.current) return;
        const store = await import('expo-secure-store');
        await store.setItemAsync(key, raw, { keychainAccessible: store.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
      }).then(() => { if (revision === saveVersion.current) setFailed(false); },
        () => { if (revision === saveVersion.current) setFailed(true); });
    };
    latest.current = save;
    const timer = setTimeout(save, 450);
    return () => clearTimeout(timer);
  }, [scope, loading, finished, form, profile]);
  return { loading, restored, failed, profile, setProfile, files };
}
