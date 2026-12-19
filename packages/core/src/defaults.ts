/**
 * Séquence proposée à la création du compte ; tout est modifiable ensuite.
 * Les textes ne supposent pas qu'un rappel précédent a été reçu : en rattrapage, le palier 2 ou 3
 * peut être le premier email envoyé pour une facture.
 */
export const DEFAULT_STEPS = [
  {
    rank: 1,
    offsetDays: 1,
    subject: 'Rappel : facture {{invoice_number}} arrivée à échéance',
    body: `Bonjour {{client_name}},

Sauf erreur de notre part, la facture {{invoice_number}} d'un montant de {{amount}}, arrivée à échéance le {{due_date}}, n'a pas encore été réglée.

Il s'agit sans doute d'un simple oubli : pourriez-vous procéder au règlement dans les meilleurs délais ? Si le paiement a déjà été effectué, merci de ne pas tenir compte de ce message.

{{payment_instructions}}

Bien cordialement,
{{sender_name}}`,
  },
  {
    rank: 2,
    offsetDays: 7,
    subject: 'Relance : facture {{invoice_number}} en retard de {{days_late}} jours',
    body: `Bonjour {{client_name}},

Sauf erreur de notre part, la facture {{invoice_number}} ({{amount}}), échue le {{due_date}}, reste impayée à ce jour, soit {{days_late}} jours de retard.

Merci de procéder au paiement sous 8 jours ou de nous indiquer si un problème empêche son règlement.

{{payment_instructions}}

Cordialement,
{{sender_name}}`,
  },
  {
    rank: 3,
    offsetDays: 15,
    subject: 'Dernière relance amiable : facture {{invoice_number}} impayée',
    body: `Bonjour {{client_name}},

La facture {{invoice_number}} d'un montant de {{amount}} reste impayée {{days_late}} jours après son échéance du {{due_date}}.

Sans règlement de votre part sous 8 jours, nous serons contraints d'engager une procédure de recouvrement.

{{payment_instructions}}

{{sender_name}}`,
  },
] as const;
