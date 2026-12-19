import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { decodeCsvBuffer, parseInvoiceCsv } from '@relances/core/csv';
import type { AppContext } from '../context';
import { badRequest } from '../lib/errors';
import { currentUserId } from '../plugins/auth';
import { countExisting, importInvoiceRows } from '../services/import';

const importQuery = z.object({
  dryRun: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
});

export async function importRoutes(app: FastifyInstance, { prisma }: AppContext) {
  /**
   * POST /imports?dryRun=true : analyse le fichier et renvoie un aperçu, sans rien écrire.
   * POST /imports?dryRun=false : importe les lignes valides ; les lignes en erreur sont ignorées.
   */
  app.post('/imports', async (request, reply) => {
    const userId = currentUserId(request);
    const { dryRun } = importQuery.parse(request.query);
    const file = await request.file();
    if (!file) throw badRequest('Aucun fichier reçu (champ « file »).', 'NO_FILE');
    const buffer = await file.toBuffer();
    const parsed = parseInvoiceCsv(decodeCsvBuffer(buffer));

    if (dryRun) {
      const existing = await countExisting(prisma, userId, parsed.rows);
      return {
        dryRun: true,
        filename: file.filename,
        delimiter: parsed.delimiter,
        validRows: parsed.rows.length,
        toCreate: parsed.rows.length - existing,
        toUpdate: existing,
        errors: parsed.errors,
        preview: parsed.rows.slice(0, 50),
      };
    }

    const counts = await importInvoiceRows(prisma, userId, parsed.rows, new Date());
    const record = await prisma.csvImport.create({
      data: {
        userId,
        filename: file.filename.slice(0, 255),
        createdCount: counts.created,
        updatedCount: counts.updated,
        errorCount: parsed.errors.length,
        errors: parsed.errors.slice(0, 500).map((e) => ({ ...e })),
      },
    });
    return reply.status(201).send({ dryRun: false, importId: record.id, ...counts, errors: parsed.errors });
  });

  app.get('/imports', async (request) => {
    const imports = await prisma.csvImport.findMany({
      where: { userId: currentUserId(request) },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: { id: true, filename: true, createdCount: true, updatedCount: true, errorCount: true, createdAt: true },
    });
    return { imports };
  });
}
