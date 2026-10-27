import { buildInstructions } from '../domain/instructions.js';
import { buildAnalysisRow } from '../domain/analysis-row.js';
import { isAdmin } from '../domain/roles.js';



export function createAnalysisService({ db, credits, effectiveConfigService, visionService, analyses, logger }) {
  const saveAndSettle = db.transaction((row, reservation, onSave) => {
    const id = analyses.insert(row);
    if (reservation && !credits.attachAnalysis(reservation.entryId, id))
      throw new Error(`reserve ${reservation.entryId} could not be settled`);
    onSave?.(id);
    return id;
  });

  const service = {
    reserve(user, { jobId } = {}) {
      if (isAdmin(user)) return null;
      return { entryId: credits.reserve(user.id, { jobId }) };
    },

    async run({ user, sampleType, jpeg, source, reservation, onSave }) {
      const resolved = effectiveConfigService.resolve(sampleType);
      const instructions = buildInstructions({
        shared: resolved.shared.body,
        sample: resolved.sample.body,
        sampleType,
      });
      const { result, model } = await visionService.classify({
        apiKey: resolved.apiKey,
        model: resolved.model,
        effort: resolved.effort,
        instructions,
        jpeg,
        sampleType,
      });
      const row = buildAnalysisRow({
        userId: user.id,
        source,
        sampleType,
        result,
        model,
        blocks: resolved,
        instructions,
      });
      const id = saveAndSettle(row, reservation, onSave);
      try {
        logger?.info?.('analysis saved', { analysisId: id, sampleType, source });
      } catch {
      }
      return analyses.byId(id);
    },

    release(user, reservation) {
      if (!reservation) return;
      credits.refund(user.id, reservation.entryId);
    },

    async analyzeNow({ user, sampleType, jpeg, source }) {
      const reservation = service.reserve(user);
      try {
        return await service.run({ user, sampleType, jpeg, source, reservation });
      } catch (error) {
        try {
          service.release(user, reservation);
        } catch (refundError) {
          logger?.error?.('refund after a failed analysis failed', {
            entryId: reservation?.entryId,
            error: refundError?.name,
          });
        }
        throw error;
      }
    },
  };
  return service;
}
