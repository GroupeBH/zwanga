import { randomUUID } from "expo-crypto";
import { useCallback, useEffect, useRef, useState } from "react";
import { useCreateProCaseMutation, useUpdateDocumentCaseMutation, useLazyGetCurrentDocumentCaseQuery } from "@/store/api/proServicesApi";
import type {
  ProApplication,
  ProOffering,
  ServiceCode,
  ProCase,
  DocumentIdentity,
} from "@/types/proServices";
import { proError } from "./model";
import { useDocumentAutosave } from './useDocumentAutosave';
import type { DocumentPackEstimate } from '@/types/documentPacks';
import {
  applicationSnapshot,
  serviceFormSteps,
  validateProStep,
  type FormErrors,
  type FormStep,
} from "./proServiceFormModel";

type Submission = {
  identity?: DocumentIdentity;
  serviceCode: ServiceCode;
  submissionKey: string;
  contactConsent: true;
  application: ProApplication;
};

export function useProServiceForm(
  offering: ProOffering,
  initial: { fullName: string; phone: string },
  existing?: Pick<ProCase, 'id' | 'application' | 'updatedAt' | 'editMode'>,
  active = true,
  draft?: { userId?: string; cancelledId?: string; finished: boolean },
) {
  const [form, setForm] = useState<ProApplication>(() => existing ? { ...applicationSnapshot(existing.application),
    ...(existing.editMode !== 'add_documents' && existing.application.documentPack && !existing.application.documentVehicleType
      ? { documentVehicleType: existing.application.documentPack.code } : {}),
    ...(existing.application.documentPackEstimate ? { documentPackEstimate: existing.application.documentPackEstimate } : {}),
    ...(existing.editMode === 'renewal' ? { documentPack: undefined, documentPackEstimate: undefined } : {}),
  } : ({
    ...initial,
    vehicleDescription: "",
    plate: "",
    documents: [],
    description: "",
  }));
  const [step, setStep] = useState<FormStep>(0);
  const [documentChoice, setDocumentChoice] = useState<'pack' | 'custom' | undefined>(
    existing ? existing.application.documentPack ? 'pack' : 'custom' : undefined,
  );
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  const [message, setMessage] = useState("");
  const [sent, setSent] = useState<string>();
  const [uncertain, setUncertain] = useState(false);
  const [mustReload, setMustReload] = useState(false);
  const [alreadyExists, setAlreadyExists] = useState(false);
  const [existingId, setExistingId] = useState<string>();
  const [create, mutation] = useCreateProCaseMutation();
  const [update, updating] = useUpdateDocumentCaseMutation();
  const [checkCurrent, checking] = useLazyGetCurrentDocumentCaseQuery();
  const pending = useRef<Submission | null>(null);
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const activeRef = useRef(active);
  activeRef.current = active;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const busy = mutation.isLoading || updating.isLoading || checking.isFetching;
  const additionsOnly = existing?.editMode === 'add_documents';
  const continuation = additionsOnly || existing?.editMode === 'renewal';
  const chooseVehicle = !!offering.intake && additionsOnly && !existing?.application.documentVehicleType && !existing?.application.documentPack;
  const steps = serviceFormSteps(offering.code === 'documents', additionsOnly, chooseVehicle);
  const stepId = steps[step].id;
  const fixedDocuments = additionsOnly ? existing.application.documents : [];
  const restore = useCallback((saved: ProApplication) => {
    setForm(saved);
    // Always review the current catalogue again before any commitment.
    if (saved.documentVehicleType && saved.documents.length && (!additionsOnly || chooseVehicle)) setStep(1);
  }, [additionsOnly, chooseVehicle]);
  const autosave = useDocumentAutosave(draft?.userId, offering, existing, draft?.cancelledId, form, restore,
    !!sent || alreadyExists || !!draft?.finished);
  const locked = busy || uncertain || !!sent || mustReload || alreadyExists || autosave.loading;
  const change = <K extends keyof ProApplication>(
    key: K,
    value: ProApplication[K],
  ) => {
    if (locked || inFlight.current) return;
    if (additionsOnly && !(chooseVehicle && key === 'documentVehicleType') && (key !== 'documents' || fixedDocuments.some(code => !(value as string[]).includes(code)))) return;
    setForm((previous) => ({ ...previous, [key]: value,
      ...((key === 'documents' || key === 'documentVehicleType') && !additionsOnly ? { documentPack: undefined, documentPackEstimate: undefined } : {}),
    }));
    if (key === 'documents' && !additionsOnly) setDocumentChoice('custom');
    if (form[key] !== value && (key === 'plate' || key === 'vehicleDescription' || key === 'documentVehicleType')) {
      autosave.setProfile(profile => profile && ({ ...profile, chassis: '', usage: '',
        ...(key === 'plate' ? { plate: String(value ?? '') } : {}),
        ...(key === 'vehicleDescription' ? { vehicle: String(value ?? '') } : {}) }));
    }
    setErrors((previous) => ({ ...previous, [key]: undefined }));
    setMessage("");
    // The contact consent belongs to the reviewed information, not an earlier draft.
    setConsent(false);
  };
  const choosePack = (pack?: DocumentPackEstimate) => {
    if (locked || inFlight.current || additionsOnly) return;
    setDocumentChoice(pack ? 'pack' : 'custom');
    setForm(previous => ({ ...previous,
      ...(pack ? { documentVehicleType: pack.code } : {}),
      documentPack: pack ? { code: pack.code, version: pack.version } : undefined,
      documentPackEstimate: pack,
      documents: pack ? [...new Set(pack.documents.map(doc => doc.code))] : previous.documents,
    }));
    setErrors({}); setMessage(''); setConsent(false);
  };
  const goTo = useCallback(
    (next: FormStep) => {
      if (locked || inFlight.current || !Number.isInteger(next) || next < 0 || next >= steps.length) return;
      setStep(next);
      setMessage("");
      setErrors({});
    },
    [locked, steps.length],
  );
  const next = () => {
    if (locked || inFlight.current || stepId === 'review') return;
    const checked = additionsOnly && offering.intake
      ? { ...form, documents: form.documents.filter(code => !fixedDocuments.includes(code)) } : form;
    const invalid = validateProStep(checked, offering, stepId, consent, !additionsOnly);
    if (stepId === 'documents' && additionsOnly && !form.documents.some(code => !fixedDocuments.includes(code)))
      invalid.documents = 'Choisissez un document à ajouter.';
    if (stepId === 'documents' && offering.intake) {
      const vehicle = form.documentVehicleType ?? form.documentPack?.code;
      const selected = form.documents.filter(code => !fixedDocuments.includes(code));
      const missing = selected.find(code => !offering.intake!.prices.some(row => row.vehicle === vehicle && row.code === code));
      if (missing) {
        const label = offering.documentOptions.find(doc => doc.code === missing)?.label ?? 'Document';
        invalid.documents = `${label} indisponible pour ce véhicule. Retirez-le pour continuer.`;
      }
    }
    setErrors(invalid);
    if (!Object.keys(invalid).length) setStep((step + 1) as FormStep);
  };
  const toggleConsent = () => {
    if (locked || inFlight.current) return;
    setConsent((previous) => !previous);
    setErrors((previous) => ({ ...previous, consent: undefined }));
  };
  const submit = async (identity?: DocumentIdentity) => {
    if (!activeRef.current || inFlight.current || busy || sent || mustReload || alreadyExists || stepId !== 'review') return;
    if (!pending.current && offering.code === 'documents' && !identity && (offering.intake || draft?.userId)) return;
    // An uncertain attempt must replay the exact payload/key, even if the catalogue changed.
    if (!pending.current) {
      if (!existing && offering.availability !== "open") {
        setMessage(
          "Les nouvelles demandes sont temporairement indisponibles pour ce service.",
        );
        return;
      }
      const invalid = validateProStep(form, offering, 'review', consent, !additionsOnly);
      if (additionsOnly && !form.documents.some(code => !fixedDocuments.includes(code)))
        invalid.documents = 'Choisissez un nouveau document à ajouter.';
      setErrors(invalid);
      if (Object.keys(invalid).length) {
        if (invalid.documentVehicleType) setStep(0);
        else if (invalid.documents) setStep(Math.max(0, steps.findIndex(item => item.id === 'documents')));
        else if (invalid.description) setStep(0);
        else if (offering.code !== 'documents' && (invalid.fullName || invalid.phone))
          setStep(steps.findIndex(item => item.id === 'contact'));
        return;
      }
    }
    inFlight.current = true;
    setMessage("");
    try {
      // Recheck immediately before the first POST, including drafts left open or
      // resumed after another device created a dossier. Never replace an uncertain key.
      if (!existing && offering.code === 'documents' && !pending.current) {
        const verification = await checkCurrent(undefined, false).unwrap();
        if (!mounted.current || !activeRef.current) return;
        if (!verification || (verification.request !== null && !verification.request?.id))
          throw new Error('Document case verification unavailable');
        if (verification.request) {
          setExistingId(verification.request.id);
          setAlreadyExists(true);
          setMessage('Une demande existe déjà. Retrouvez son suivi.');
          return;
        }
      }
      pending.current ??= {
        ...(offering.code === 'documents' && identity && { identity }),
        serviceCode: offering.code,
        submissionKey: randomUUID(),
        contactConsent: true,
        application: applicationSnapshot(form),
      };
      const response = existing
        ? await update({ id: existing.id, expectedUpdatedAt: existing.updatedAt,
            ...(pending.current.identity && { identity: pending.current.identity }),
            mutationId: pending.current.submissionKey, contactConsent: true,
            application: pending.current.application }).unwrap()
        : await create(pending.current).unwrap();
      if (!mounted.current) return;
      setSent(response.id);
      setUncertain(false);
    } catch (error) {
      if (!mounted.current) return;
      const status = (error as { status?: number | string })?.status;
      const code = (error as { data?: { code?: string } })?.data?.code;
      if (code === 'DOCUMENT_REQUEST_ALREADY_EXISTS') {
        setAlreadyExists(true);
        const knownId = (error as { data?: { existingCaseId?: string } })?.data?.existingCaseId;
        if (knownId) setExistingId(knownId);
      }
      if (code === 'DOCUMENT_PACK_CHANGED' && !uncertain && !additionsOnly) {
        // A legacy draft may still carry a pack. Its definitive rejection must
        // not strand the user in a vehicle-pack picker that no longer exists.
        setForm(previous => ({ ...previous, documentPack: undefined, documentPackEstimate: undefined }));
        setDocumentChoice('custom');
        setConsent(false);
        setStep(0);
      }
      if (code === 'DOCUMENT_REQUEST_CHANGED' || code === 'DOCUMENT_REQUEST_NOT_EDITABLE') setMustReload(true);
      const definitive =
        !uncertain &&
        typeof status === "number" &&
        status >= 400 &&
        status < 500;
      // A later 429/401 cannot rule out that a previously timed-out attempt was saved.
      if (definitive) pending.current = null;
      setUncertain(!!pending.current && !definitive);
      setMessage(code === 'DOCUMENT_PACK_CHANGED' && !uncertain && !additionsOnly
        ? 'Les tarifs ont changé. Vérifiez vos documents et leur nouvelle estimation.' : proError(error));
    } finally {
      inFlight.current = false;
    }
  };
  return {
    autosave,
    form,
    step,
    stepId,
    steps,
    documentChoice,
    consent,
    errors,
    message,
    sent,
    uncertain,
    mustReload,
    alreadyExists,
    existingId,
    hasAttempt: !!pending.current || inFlight.current,
    additionsOnly,
    continuation,
    fixedDocuments,
    locked,
    busy,
    change,
    choosePack,
    goTo,
    next,
    toggleConsent,
    submit,
  };
}
