'use client';

import { useState } from 'react';
import useSWR from 'swr';
import { Alert, Badge, Button, Card, Field, Input, Loading, PageHeader, Textarea } from '@/components/ui';
import { api, errorMessage, fetcher } from '@/lib/api';
import type { RenderedEmail, Step } from '@/lib/types';

interface StepsResponse {
  steps: Step[];
  variables: string[];
}

function StepEditor({ step, onSaved }: { step: Step; onSaved: () => Promise<unknown> }) {
  const [draft, setDraft] = useState(step);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: 'green' | 'rose'; text: string } | null>(null);
  const [preview, setPreview] = useState<RenderedEmail | null>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(step);

  async function save() {
    setSaving(true);
    setMessage(null);
    try {
      await api(`/steps/${step.id}`, {
        method: 'PUT',
        json: { offsetDays: draft.offsetDays, subject: draft.subject, body: draft.body, active: draft.active },
      });
      await onSaved();
      setMessage({ tone: 'green', text: 'Palier enregistré.' });
    } catch (err) {
      setMessage({ tone: 'rose', text: errorMessage(err) });
    } finally {
      setSaving(false);
    }
  }

  async function showPreview() {
    setMessage(null);
    try {
      const res = await api<{ preview: RenderedEmail }>('/steps/preview', {
        method: 'POST',
        json: { subject: draft.subject, body: draft.body, rank: draft.rank },
      });
      setPreview(res.preview);
    } catch (err) {
      setMessage({ tone: 'rose', text: errorMessage(err) });
    }
  }

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
        <div className="flex items-center gap-3">
          <h2 className="text-base font-semibold text-slate-900">Relance {step.rank}</h2>
          {step.rank >= 2 && <Badge tone="indigo">+ pénalités et indemnité de 40 €</Badge>}
          {!draft.active && <Badge>Désactivée</Badge>}
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} />
          Active
        </label>
      </div>
      <div className="grid gap-4 px-5 py-4 md:grid-cols-[10rem_1fr]">
        <Field label="Délai" hint="jours après l'échéance">
          <div className="flex items-center gap-2">
            <span className="text-sm text-slate-500">J+</span>
            <Input
              type="number"
              min={1}
              max={365}
              value={draft.offsetDays}
              onChange={(e) => setDraft({ ...draft, offsetDays: Number(e.target.value) })}
            />
          </div>
        </Field>
        <Field label="Objet">
          <Input value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} />
        </Field>
        <div className="md:col-span-2">
          <Field label="Message">
            <Textarea rows={11} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
          </Field>
        </div>
        {message && (
          <div className="md:col-span-2">
            <Alert tone={message.tone}>{message.text}</Alert>
          </div>
        )}
        <div className="flex flex-wrap gap-2 md:col-span-2">
          <Button onClick={save} loading={saving} disabled={!dirty}>
            Enregistrer
          </Button>
          <Button variant="secondary" onClick={showPreview}>
            Aperçu de l&apos;email complet
          </Button>
          {dirty && (
            <Button variant="ghost" onClick={() => setDraft(step)}>
              Annuler les modifications
            </Button>
          )}
        </div>
        {preview && (
          <div className="md:col-span-2">
            <p className="text-sm text-slate-500">
              Objet : <span className="font-medium text-slate-900">{preview.subject}</span>
            </p>
            <pre className="mt-2 max-h-96 overflow-y-auto rounded-md bg-slate-50 p-4 font-sans text-sm whitespace-pre-wrap text-slate-800 ring-1 ring-slate-200">
              {preview.text}
            </pre>
          </div>
        )}
      </div>
    </Card>
  );
}

export default function SequencesPage() {
  const { data, error, mutate } = useSWR<StepsResponse>('/steps', fetcher);
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  async function addStep() {
    if (!data) return;
    setAdding(true);
    setAddError(null);
    const last = data.steps.at(-1);
    try {
      await api('/steps', {
        method: 'POST',
        json: {
          offsetDays: (last?.offsetDays ?? 0) + 15,
          subject: 'Nouvelle relance : facture {{invoice_number}}',
          body: 'Bonjour {{client_name}},\n\nLa facture {{invoice_number}} ({{amount}}) reste impayée depuis le {{due_date}}.\n\n{{sender_name}}',
          active: true,
        },
      });
      await mutate();
    } catch (err) {
      setAddError(errorMessage(err));
    } finally {
      setAdding(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Séquences de relance"
        description="Chaque palier part une seule fois par facture. Si une facture est importée avec du retard, seul le palier le plus récent est envoyé."
        actions={
          <Button variant="secondary" onClick={addStep} loading={adding}>
            Ajouter un palier
          </Button>
        }
      />
      {(error || addError) && (
        <div className="mb-4">
          <Alert>{addError ?? errorMessage(error)}</Alert>
        </div>
      )}
      {!data ? (
        <Loading />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_16rem]">
          <div className="space-y-6">
            {data.steps.map((step) => (
              <StepEditor key={`${step.id}-${step.offsetDays}-${step.active}`} step={step} onSaved={() => mutate()} />
            ))}
          </div>
          <Card className="h-fit p-5 lg:sticky lg:top-8">
            <h2 className="text-sm font-semibold text-slate-900">Variables disponibles</h2>
            <ul className="mt-3 space-y-1">
              {data.variables.map((v) => (
                <li key={v} className="font-mono text-xs text-indigo-700">{`{{${v}}}`}</li>
              ))}
            </ul>
            <p className="mt-4 text-xs text-slate-500">
              Toujours ajoutés en bas de l&apos;email : numéro, montant et échéance de la facture, vos coordonnées, le lien d&apos;arrêt des relances et, à partir de
              la relance 2, les mentions légales.
            </p>
          </Card>
        </div>
      )}
    </>
  );
}
