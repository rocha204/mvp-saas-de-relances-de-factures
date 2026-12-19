import { describe, expect, it } from 'vitest';
import {
  buildLegalNotice,
  DEFAULT_LEGAL_NOTICE,
  findUnknownVariables,
  missingSenderFields,
  renderReminderEmail,
  type ReminderContext,
} from '../src/template';
import { DEFAULT_STEPS } from '../src/defaults';

const context: ReminderContext = {
  clientName: 'Atelier Dupont',
  invoiceNumber: 'F-2026-042',
  amountCents: 123456,
  issueDate: '2026-11-01',
  dueDate: '2026-12-01',
  daysLate: 8,
  stopUrl: 'https://app.example.fr/stop/abc123',
  sender: {
    name: 'Studio Martin',
    email: 'contact@studio-martin.fr',
    address: '12 rue des Lilas, 69003 Lyon',
    phone: '06 12 34 56 78',
    siret: '123 456 789 00012',
    paymentInstructions: null,
  },
};

const step = (rank: 1 | 2 | 3) => DEFAULT_STEPS[rank - 1]!;

describe('renderReminderEmail', () => {
  it('inclut toujours numéro, montant, échéance et coordonnées de l’émetteur', () => {
    const email = renderReminderEmail({
      subjectTemplate: 'Relance',
      bodyTemplate: 'Bonjour, merci de régler.', // modèle minimal sans aucune variable
      stepRank: 1,
      legalNoticeText: null,
      context,
    });
    const text = email.text.replace(/\s/g, ' ');
    expect(text).toContain('Facture n° F-2026-042');
    expect(text).toContain('1 234,56 €');
    expect(text).toContain("Date d'échéance : 01/12/2026");
    expect(text).toContain('Studio Martin');
    expect(text).toContain('12 rue des Lilas, 69003 Lyon');
    expect(text).toContain('contact@studio-martin.fr');
    expect(text).toContain('SIRET : 123 456 789 00012');
    expect(email.text).toContain(context.stopUrl);
    expect(email.html).toContain(`href="${context.stopUrl}"`);
  });

  it("n'ajoute pas les mentions de pénalités à la 1re relance", () => {
    const email = renderReminderEmail({
      subjectTemplate: step(1).subject,
      bodyTemplate: step(1).body,
      stepRank: 1,
      legalNoticeText: DEFAULT_LEGAL_NOTICE,
      context,
    });
    expect(email.text).not.toContain('L441-10');
    expect(email.text).not.toContain('40 €');
  });

  it('ajoute les pénalités et l’indemnité de 40 € à partir de la 2e relance', () => {
    const email = renderReminderEmail({
      subjectTemplate: step(2).subject,
      bodyTemplate: step(2).body,
      stepRank: 2,
      legalNoticeText: DEFAULT_LEGAL_NOTICE,
      context,
    });
    expect(email.subject).toBe('Relance : facture F-2026-042 en retard de 8 jours');
    expect(email.text).toContain('L441-10');
    expect(email.text).toContain('40 €');
  });

  it('utilise le texte de pénalités configuré', () => {
    const email = renderReminderEmail({
      subjectTemplate: 'x',
      bodyTemplate: 'y',
      stepRank: 3,
      legalNoticeText: 'Pénalités au taux de 3 fois le taux légal. Indemnité forfaitaire : 40 euros.',
      context,
    });
    expect(email.text).toContain('3 fois le taux légal');
    expect(email.text.match(/40 (€|euros)/g)).toHaveLength(1);
  });

  it("échappe le HTML des données importées", () => {
    const email = renderReminderEmail({
      subjectTemplate: 'Relance {{client_name}}',
      bodyTemplate: 'Bonjour {{client_name}}',
      stepRank: 1,
      legalNoticeText: null,
      context: { ...context, clientName: '<script>alert(1)</script>' },
    });
    expect(email.html).not.toContain('<script>');
    expect(email.html).toContain('&lt;script&gt;');
  });

  it('ne laisse pas de trou quand une variable est vide', () => {
    const email = renderReminderEmail({
      subjectTemplate: step(1).subject,
      bodyTemplate: step(1).body,
      stepRank: 1,
      legalNoticeText: null,
      context,
    });
    expect(email.text).not.toMatch(/\n{3,}/);
  });
});

describe('buildLegalNotice', () => {
  it("rajoute l'indemnité de 40 € si le texte configuré l'a retirée", () => {
    const notice = buildLegalNotice('Des pénalités de retard sont applicables.');
    expect(notice).toContain('Des pénalités de retard sont applicables.');
    expect(notice).toContain('40 €');
  });

  it('ne confond pas 140 € avec 40 €', () => {
    expect(buildLegalNotice('Frais de dossier : 140 €.')).toContain('indemnité forfaitaire pour frais de recouvrement de 40 €');
  });

  it('utilise le texte par défaut si le texte configuré est vide', () => {
    expect(buildLegalNotice('  ')).toBe(DEFAULT_LEGAL_NOTICE);
  });
});

describe('findUnknownVariables', () => {
  it('détecte les variables inconnues', () => {
    expect(findUnknownVariables('Bonjour {{client_name}}, {{montant}} {{ due_date }}')).toEqual(['montant']);
  });

  it('valide les modèles par défaut', () => {
    for (const s of DEFAULT_STEPS) {
      expect(findUnknownVariables(s.subject + s.body)).toEqual([]);
    }
  });
});

describe('missingSenderFields', () => {
  it('liste les coordonnées obligatoires manquantes', () => {
    expect(missingSenderFields({ name: 'Studio', email: '', address: '  ' })).toEqual(['email de contact', 'adresse postale']);
    expect(missingSenderFields(context.sender)).toEqual([]);
  });
});
