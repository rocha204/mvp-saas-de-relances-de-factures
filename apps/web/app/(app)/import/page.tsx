'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import useSWR from 'swr';
import { Alert, Button, Card, PageHeader, Td, Th } from '@/components/ui';
import { api, errorMessage, fetcher } from '@/lib/api';
import { formatDate, formatDateTime, formatEuros } from '@/lib/format';
import type { ImportPreview, ImportResult } from '@/lib/types';

const COLUMNS = [
  ['numero', 'Numéro de facture (unique)'],
  ['client', 'Nom du client'],
  ['email_client', 'Email du destinataire des relances'],
  ['montant_ttc', 'Montant TTC, ex. 1 234,56'],
  ['date_emission', 'JJ/MM/AAAA ou AAAA-MM-JJ'],
  ['date_echeance', 'JJ/MM/AAAA ou AAAA-MM-JJ'],
  ['paye', 'oui / non (vide = non)'],
] as const;

interface ImportHistory {
  imports: { id: string; filename: string; createdCount: number; updatedCount: number; errorCount: number; createdAt: string }[];
}

export default function ImportPage() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<'preview' | 'import' | null>(null);
  const { data: history, mutate: refreshHistory } = useSWR<ImportHistory>('/imports', fetcher);

  async function send(selected: File, dryRun: boolean) {
    const form = new FormData();
    form.append('file', selected);
    return api<ImportPreview | ImportResult>(`/imports?dryRun=${dryRun}`, { method: 'POST', body: form });
  }

  async function analyse(selected: File) {
    setFile(selected);
    setPreview(null);
    setResult(null);
    setError(null);
    setLoading('preview');
    try {
      setPreview((await send(selected, true)) as ImportPreview);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(null);
    }
  }

  async function confirmImport() {
    if (!file) return;
    setLoading('import');
    setError(null);
    try {
      setResult((await send(file, false)) as ImportResult);
      setPreview(null);
      await refreshHistory();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(null);
    }
  }

  function reset() {
    setFile(null);
    setPreview(null);
    setResult(null);
    if (inputRef.current) inputRef.current.value = '';
  }

  return (
    <>
      <PageHeader
        title="Importer des factures"
        description="Les factures déjà importées (même numéro) sont mises à jour. Une facture marquée « payée » ne reçoit plus de relance."
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card className="p-5">
            <label
              className="flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-300 px-6 py-10 text-center hover:border-indigo-400"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const dropped = e.dataTransfer.files[0];
                if (dropped) void analyse(dropped);
              }}
            >
              <span className="text-sm font-medium text-slate-900">{file ? file.name : 'Choisissez ou déposez un fichier CSV'}</span>
              <span className="mt-1 text-xs text-slate-500">Séparateur « ; » ou « , » · UTF-8 ou Windows-1252 · 2 Mo et 5 000 lignes max.</span>
              <input
                ref={inputRef}
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                onChange={(e) => {
                  const selected = e.target.files?.[0];
                  if (selected) void analyse(selected);
                }}
              />
            </label>
            {loading === 'preview' && <p className="mt-4 text-sm text-slate-500">Analyse du fichier…</p>}
          </Card>

          {error && <Alert>{error}</Alert>}

          {result && (
            <Alert tone="green">
              Import terminé : {result.created} facture(s) créée(s), {result.updated} mise(s) à jour
              {result.markedPaid > 0 && `, dont ${result.markedPaid} passée(s) en payée`}.
              {result.errors.length > 0 && ` ${result.errors.length} ligne(s) ignorée(s) à cause d'erreurs.`}{' '}
              <Link href="/invoices" className="font-medium underline">
                Voir les factures
              </Link>
            </Alert>
          )}

          {preview && (
            <Card>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
                <div className="text-sm text-slate-700">
                  <strong className="text-slate-900">{preview.validRows}</strong> ligne(s) valide(s) : {preview.toCreate} nouvelle(s), {preview.toUpdate} mise(s) à jour
                  {preview.errors.length > 0 && (
                    <>
                      {' '}
                      · <span className="text-rose-700">{preview.errors.length} erreur(s)</span>
                    </>
                  )}
                </div>
                <div className="flex gap-2">
                  <Button variant="ghost" onClick={reset}>
                    Annuler
                  </Button>
                  <Button onClick={confirmImport} loading={loading === 'import'} disabled={preview.validRows === 0}>
                    Importer {preview.validRows} facture(s)
                  </Button>
                </div>
              </div>
              {preview.errors.length > 0 && (
                <div className="max-h-60 overflow-y-auto border-b border-slate-200 bg-rose-50/50 px-5 py-3">
                  <p className="mb-2 text-xs font-semibold text-rose-800 uppercase">Lignes ignorées</p>
                  <ul className="space-y-1 text-sm text-rose-800">
                    {preview.errors.map((e, i) => (
                      <li key={i}>
                        {e.line > 0 && <span className="font-mono text-xs">Ligne {e.line} · </span>}
                        {e.message}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {preview.preview.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-200">
                    <thead className="bg-slate-50">
                      <tr>
                        <Th>Ligne</Th>
                        <Th>N°</Th>
                        <Th>Client</Th>
                        <Th className="text-right">Montant</Th>
                        <Th>Émission</Th>
                        <Th>Échéance</Th>
                        <Th>Payée</Th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {preview.preview.map((row) => (
                        <tr key={row.line}>
                          <Td className="font-mono text-xs text-slate-400">{row.line}</Td>
                          <Td className="font-medium text-slate-900">{row.number}</Td>
                          <Td>
                            {row.clientName}
                            <div className="text-xs text-slate-500">{row.clientEmail}</div>
                          </Td>
                          <Td className="text-right tabular-nums">{formatEuros(row.amountCents)}</Td>
                          <Td>{formatDate(row.issueDate)}</Td>
                          <Td>{formatDate(row.dueDate)}</Td>
                          <Td>{row.paid ? 'Oui' : 'Non'}</Td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {preview.validRows > preview.preview.length && (
                    <p className="px-5 py-3 text-xs text-slate-500">Aperçu des {preview.preview.length} premières lignes.</p>
                  )}
                </div>
              )}
            </Card>
          )}
        </div>

        <div className="space-y-6">
          <Card className="p-5">
            <h2 className="text-sm font-semibold text-slate-900">Colonnes attendues</h2>
            <p className="mt-1 text-xs text-slate-500">Une ligne d&apos;en-tête est obligatoire. Accents, majuscules et ordre des colonnes sont libres.</p>
            <dl className="mt-3 space-y-2 text-sm">
              {COLUMNS.map(([name, help]) => (
                <div key={name}>
                  <dt className="font-mono text-xs text-indigo-700">{name}</dt>
                  <dd className="text-slate-600">{help}</dd>
                </div>
              ))}
            </dl>
            <a href="/exemple-factures.csv" download className="mt-4 inline-block text-sm font-medium text-indigo-700 hover:underline">
              Télécharger un fichier d&apos;exemple
            </a>
          </Card>
          {history && history.imports.length > 0 && (
            <Card className="p-5">
              <h2 className="text-sm font-semibold text-slate-900">Derniers imports</h2>
              <ul className="mt-3 space-y-2 text-sm">
                {history.imports.map((imp) => (
                  <li key={imp.id} className="text-slate-600">
                    <div className="truncate font-medium text-slate-900">{imp.filename}</div>
                    <div className="text-xs">
                      {formatDateTime(imp.createdAt)} · +{imp.createdCount} / ~{imp.updatedCount}
                      {imp.errorCount > 0 && ` · ${imp.errorCount} erreur(s)`}
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
