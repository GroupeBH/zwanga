import type { ProApplication, ProOffering } from "@/types/proServices";
import { documentVehicleTypes } from './documentVehicleTypes';

export type FormStep = number;
export type FormStepId = 'vehicle' | 'need' | 'documents' | 'contact' | 'review';
export type FormErrors = Partial<
  Record<keyof ProApplication | "consent", string>
>;
export function serviceFormSteps(documents: boolean, additionsOnly = false, chooseVehicle = false): { id: FormStepId; label: string }[] {
  if (!documents) return [
    { id: 'need', label: 'Votre besoin' }, { id: 'contact', label: 'Coordonnées' }, { id: 'review', label: 'Vérification' },
  ];
  if (additionsOnly) return [
    ...(chooseVehicle ? [{ id: 'vehicle' as const, label: 'Véhicule' }] : []),
    { id: 'documents', label: 'Documents à ajouter' }, { id: 'review', label: 'Vérification' }];
  return [
    { id: 'vehicle', label: 'Véhicule' },
    { id: 'documents', label: 'Documents' },
    { id: 'review', label: 'Vérification' },
  ];
}

export function validateProStep(
  form: ProApplication,
  offering: ProOffering,
  step: FormStepId,
  consent: boolean,
  requireVehicleType = false,
): FormErrors {
  const errors: FormErrors = {};
  if (offering.code === 'documents' && (step === 'vehicle' || (step === 'review' && requireVehicleType)) &&
      !documentVehicleTypes.some(item => item.code === form.documentVehicleType))
    errors.documentVehicleType = 'Choisissez le type de véhicule.';
  if (step === 'need' || step === 'documents' || step === 'review') {
    if (offering.code === "documents" && !form.documents.length)
      errors.documents = "Choisissez au moins un document.";
    if (
      form.documents.some(
        (code) => !offering.documentOptions.some((doc) => doc.code === code),
      )
    )
      errors.documents =
        "Cette sélection a changé. Choisissez à nouveau vos documents.";
    if (offering.code !== "documents" && form.description.trim().length < 10)
      errors.description =
        "Décrivez votre besoin en quelques mots (10 caractères minimum).";
  }
  if (step === 'contact' || step === 'review') {
    if (form.fullName.trim().length < 3)
      errors.fullName = "Indiquez votre nom complet (3 caractères minimum).";
    if (
      !/^\+?[\d ()-]{8,20}$/.test(form.phone.trim()) ||
      form.phone.replace(/\D/g, "").length < 8
    )
      errors.phone = "Indiquez un numéro valide sur lequel vous joindre.";
  }
  if (step === 'review' && !consent)
    errors.consent =
      "Autorisez l’équipe à vous contacter pour envoyer la demande.";
  return errors;
}

export function applicationSnapshot(form: ProApplication): ProApplication {
  return {
    ...(form.documentVehicleType ? { documentVehicleType: form.documentVehicleType } : {}),
    ...(form.documentPack ? { documentPack: { code: form.documentPack.code, version: form.documentPack.version } } : {}),
    fullName: form.fullName.trim(),
    phone: form.phone.trim(),
    vehicleDescription: form.vehicleDescription.trim(),
    plate: form.plate?.trim() ?? "",
    documents: [...form.documents],
    description: form.description.trim(),
  };
}
