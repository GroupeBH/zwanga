import React, { useRef, useState } from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { Ionicons } from '@expo/vector-icons';
import { ServiceLayout, ServiceButton, s } from '@/features/pro-services/ServiceLayout';
import { useAccountScreenScope } from '@/hooks/useAccountScreenScope';
import { useScreenIsActive } from '@/hooks/useAppIsActive';
import { useDisplayReadsEnabled } from '@/hooks/useDisplayReads';
import { useAppSelector } from '@/store/hooks';
import { selectUser } from '@/store/selectors';
import { myDocuments, type PersonalDocument, type OpenDocument } from '@/store/api/personalDocumentsApi';
import { sharingModule } from '@/utils/expoCapabilities';

function status(row: PersonalDocument) {
  return row.acceptedAt
    ? 'Accepté le ' + new Date(row.acceptedAt).toLocaleDateString('fr-FR')
    : row.acceptance
      ? 'À accepter'
      : row.openedAt
        ? 'Consulté'
        : 'À consulter';
}

export default function DocumentsScreen() {
  const userId = useAppSelector(selectUser)?.id;
  const focused = useScreenIsActive();
  const active = useDisplayReadsEnabled(focused);
  return userId && active ? (
    <Documents key={userId} owner={userId} />
  ) : (
    <ServiceLayout title="Mes contrats">
      <Text style={s.text}>
        {!userId
          ? 'Connectez-vous pour consulter vos contrats.'
          : focused
            ? 'Connexion requise pour consulter vos contrats.'
            : 'Mes contrats'}
      </Text>
    </ServiceLayout>
  );
}

function Documents({ owner }: { owner: string }) {
  const [page, setPage] = useState(0);
  const [item, setItem] = useState<OpenDocument>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [checked, setChecked] = useState(false);
  const scope = useAccountScreenScope();
  const lock = useRef(false);
  const list = myDocuments.usePersonalDocumentListQuery(
    { owner, page },
    { refetchOnMountOrArgChange: true },
  );
  const [open, opened] = myDocuments.usePersonalDocumentOpenMutation();
  const [accept] = myDocuments.usePersonalDocumentAcceptMutation();
  const [pdf, downloading] = myDocuments.usePersonalDocumentDownloadMutation();

  async function run(task: (current: () => boolean) => Promise<void>) {
    const current = scope();
    if (!current() || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    setAccepted(false);
    try {
      await task(current);
    } catch {
      if (current()) setError('Action impossible. Vérifiez votre connexion et réessayez.');
    } finally {
      lock.current = false;
      if (current()) setBusy(false);
    }
  }

  async function download(id: string, current: () => boolean) {
    if (!FileSystem.cacheDirectory || !/^[0-9a-f-]{36}$/i.test(id)) throw new Error();
    const sharing = await sharingModule();
    if (!(await sharing.isAvailableAsync()) || !current()) throw new Error();
    const uri = FileSystem.cacheDirectory + 'zwanga-' + id + '-' + Date.now() + '.pdf';
    try {
      const { base64 } = await pdf(id).unwrap();
      if (!current()) return;
      await FileSystem.writeAsStringAsync(uri, base64, { encoding: FileSystem.EncodingType.Base64 });
      if (current())
        await sharing.shareAsync(uri, {
          mimeType: 'application/pdf',
          UTI: 'com.adobe.pdf',
          dialogTitle: 'Enregistrer mon contrat',
        });
    } finally {
      downloading.reset();
      await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
    }
  }

  if (item)
    return (
      <ServiceLayout
        key={item.id}
        title="Mon contrat"
        onBack={() => {
          if (!busy) {
            setItem(undefined);
            setError('');
            void list.refetch();
          }
        }}
      >
        <Text style={s.label}>{item.title}</Text>
        <Text style={s.text}>
          Version {item.version} · {status(item)}
        </Text>
        <ServiceButton
          title="Enregistrer le PDF"
          secondary
          disabled={busy}
          onPress={() => run((current) => download(item.id, current))}
        />
        <Text selectable style={s.text}>
          {item.content}
        </Text>
        {item.acceptance && !item.acceptedAt && (
          <>
            <TouchableOpacity
              accessibilityRole="checkbox"
              accessibilityState={{ checked }}
              style={[s.row, { minHeight: 48 }]}
              disabled={busy}
              onPress={() => setChecked(!checked)}
            >
              <Ionicons name={checked ? 'checkbox' : 'square-outline'} size={24} color="#aa3908" />
              <Text style={[s.label, { flex: 1 }]}>J’ai lu et j’accepte cette version</Text>
            </TouchableOpacity>
            <ServiceButton
              title="Confirmer mon accord"
              disabled={busy || !checked}
              onPress={() =>
                run(async (current) => {
                  const result = await accept({ id: item.id, digest: item.digest }).unwrap();
                  if (!current() || result.id !== item.id) return;
                  setItem(undefined);
                  setAccepted(true);
                  void list.refetch();
                })
              }
            />
          </>
        )}
        {!!error && (
          <Text style={s.error} accessibilityRole="alert">
            {error}
          </Text>
        )}
      </ServiceLayout>
    );

  return (
    <ServiceLayout key={'list' + page} title="Mes contrats">
      {accepted && (
        <Text style={s.label} accessibilityLiveRegion="polite">
          Accord enregistré.
        </Text>
      )}
      {list.isFetching || busy ? <ActivityIndicator /> : null}
      {list.isError ? (
        <ServiceButton title="Réessayer" secondary onPress={() => list.refetch()} />
      ) : (
        <>
          {list.currentData?.length === 0 && <Text style={s.text}>Aucun contrat sur cette page.</Text>}
          {list.currentData?.map((row) => (
            <TouchableOpacity
              style={[s.row, { minHeight: 60 }]}
              accessibilityRole="button"
              key={row.id}
              disabled={busy || list.isFetching}
              onPress={() =>
                run(async (current) => {
                  try {
                    const value = await open(row.id).unwrap();
                    if (current() && value.id === row.id) {
                      setItem(value);
                      setChecked(false);
                    }
                  } finally {
                    opened.reset();
                  }
                })
              }
            >
              <View style={{ flex: 1 }}>
                <Text style={s.label}>{row.title}</Text>
                <Text style={s.text}>
                  V{row.version} · {new Date(row.issuedAt).toLocaleDateString('fr-FR')} · {status(row)}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={22} color="#556570" />
            </TouchableOpacity>
          ))}
        </>
      )}
      {!!error && (
        <Text style={s.error} accessibilityRole="alert">
          {error}
        </Text>
      )}
      {page > 0 && (
        <ServiceButton title="Précédent" secondary disabled={busy} onPress={() => setPage(page - 1)} />
      )}
      {list.currentData?.length === 25 && (
        <ServiceButton title="Suivant" secondary disabled={busy} onPress={() => setPage(page + 1)} />
      )}
    </ServiceLayout>
  );
}
