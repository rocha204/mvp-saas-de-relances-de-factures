'use client';

import { useEffect, useState, type FormEvent } from 'react';
import useSWR from 'swr';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, Textarea } from '@/components/ui';
import { api, errorMessage, fetcher } from '@/lib/api';
import type { Settings, SettingsResponse } from '@/lib/types';

export default function SettingsPage() {
  const { data, error, mutate } = useSWR<SettingsResponse>('/settings', fetcher);
  const [form, setForm] = useState<Settings | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: 'green' | 'rose'; text: string } | null>(null);
  const [welcome, setWelcome] = useState(false);

  useEffect(() => {
    if (data && !form) setForm(data.settings);
  }, [data, form]);
  useEffect(() => {
    setWelcome(new URLSearchParams(window.location.search).has('welcome'));
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    setSaving(true);
    setMessage(null);
    try {
      const res = await api<SettingsResponse>('/settings', { method: 'PUT', json: form });
      await mutate(res, { revalidate: false });
      setForm(res.settings);
      setMessage({ tone: 'green', text: 'Paramètres enregistrés.' });
    } catch (err) {
      setMessage({ tone: 'rose', text: errorMessage(err) });
    } finally {
      setSaving(false);
    }
  }

  const set = (key: keyof Settings) => (e: { target: { value: string } }) => setForm((f) => (f ? { ...f, [key]: e.target.value } : f));

  return (
    <>
      <PageHeader title="Paramètres" description="Ces coordonnées figurent dans chaque relance : elles sont obligatoires avant tout envoi." />
      {welcome && (
        <div className="mb-6">
          <Alert tone="indigo">Bienvenue ! Commencez par renseigner vos coordonnées, puis importez vos factures.</Alert>
        </div>
      )}
      {error && <Alert>{errorMessage(error)}</Alert>}
      {!form || !data ? (
        <Loading />
      ) : (
        <form onSubmit={submit} className="space-y-6">
          <Card className="grid gap-4 p-5 md:grid-cols-2">
            <h2 className="text-sm font-semibold text-slate-900 md:col-span-2">Émetteur des factures</h2>
            <Field label="Nom ou raison sociale *">
              <Input required value={form.senderName} onChange={set('senderName')} />
            </Field>
            <Field label="Email de contact *" hint="Les réponses de vos clients arrivent à cette adresse.">
              <Input type="email" required value={form.senderEmail} onChange={set('senderEmail')} />
            </Field>
            <div className="md:col-span-2">
              <Field label="Adresse postale *">
                <Input required value={form.senderAddress} onChange={set('senderAddress')} placeholder="12 rue des Lilas, 69003 Lyon" />
              </Field>
            </div>
            <Field label="Téléphone">
              <Input value={form.senderPhone ?? ''} onChange={set('senderPhone')} />
            </Field>
            <Field label="SIRET">
              <Input value={form.senderSiret ?? ''} onChange={set('senderSiret')} placeholder="14 chiffres" />
            </Field>
            <div className="md:col-span-2">
              <Field label="Instructions de paiement" hint="Variable {{payment_instructions}} des modèles : IBAN, lien de paiement…">
                <Textarea rows={3} value={form.paymentInstructions ?? ''} onChange={set('paymentInstructions')} className="font-sans" />
              </Field>
            </div>
          </Card>
          <Card className="space-y-3 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">Mentions de pénalités de retard</h2>
              <Button type="button" variant="ghost" onClick={() => setForm({ ...form, legalNoticeText: data.defaultLegalNotice })}>
                Rétablir le texte par défaut
              </Button>
            </div>
            <p className="text-sm text-slate-600">
              Ajoutées automatiquement à partir de la 2e relance. Si votre texte ne mentionne pas l&apos;indemnité forfaitaire de 40 €, une phrase obligatoire est
              ajoutée.
            </p>
            <Textarea rows={5} required value={form.legalNoticeText} onChange={set('legalNoticeText')} className="font-sans" />
          </Card>
          {message && <Alert tone={message.tone}>{message.text}</Alert>}
          <Button type="submit" loading={saving}>
            Enregistrer
          </Button>
        </form>
      )}
    </>
  );
}
