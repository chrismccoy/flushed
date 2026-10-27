import { delegateMethods } from '../lib/delegate.js';
import { isAdmin } from '../domain/roles.js';
import { isPreviewBot, newNonce, shareToken } from '../domain/share-links.js';
import { hashToken } from '../lib/tokens.js';
import { NotFoundError, SharingOffError } from '../lib/errors.js';




export function createSharesService({ shares, resultsService, settingsService, secret }) {
  function tokenOf(row) {
    if (!row.nonce) return null;
    const token = shareToken(secret, row.nonce);
    return hashToken(token) === row.token_hash ? token : null;
  }

  function withToken(row) {
    const { nonce: _nonce, token_hash: _tokenHash, ...rest } = row;
    return { ...rest, token: tokenOf(row) };
  }

  function owns(userId, analysisId) {
    return resultsService.byIdIncludingTrashed(analysisId)?.user_id === userId;
  }

  return {
    share(userId, analysisId) {
      const result = resultsService.byId(analysisId);
      if (!result || result.user_id !== userId) throw new NotFoundError('Result to share not found');
      if (!settingsService.publicSharingOn()) throw new SharingOffError();
      const live = shares.liveForAnalysis(analysisId);
      if (live) {
        const token = tokenOf(live);
        if (token) return { token, createdAt: live.created_at };
        shares.revoke(live.id, userId);
      }
      const nonce = newNonce();
      const token = shareToken(secret, nonce);
      const id = shares.insert({ analysisId, token, nonce });
      return { token, createdAt: shares.byId(id).created_at };
    },

    linkFor(userId, analysisId) {
      if (!owns(userId, analysisId)) return null;
      const live = shares.liveForAnalysis(analysisId);
      return live ? { token: tokenOf(live), createdAt: live.created_at } : null;
    },

    revokeOwn(userId, analysisId) {
      if (!owns(userId, analysisId)) return false;
      const live = shares.liveForAnalysis(analysisId);
      return live ? shares.revoke(live.id, userId) : false;
    },

    revoke(shareId, adminId) {
      return shares.revoke(shareId, adminId);
    },

    open(token, { ip = null, userAgent, viewer = null, record = true } = {}) {
      if (typeof token !== 'string' || !token) return null;
      const row = shares.byToken(token);
      if (!row || row.revoked_at || !row.nonce || row.deleted_at || row.owner_disabled) return null;
      if (!settingsService.publicSharingOn()) return null;
      const result = resultsService.byId(row.analysis_id);
      if (!result) return null;
      const insider = viewer != null && (viewer.id === row.user_id || isAdmin(viewer));
      if (record && !insider && !isPreviewBot(userAgent)) shares.recordView(row.id, { ip, userAgent });
      return result;
    },

    listLive(options) {
      return shares.listLive(options).map(withToken);
    },

    detail(shareId) {
      const share = shares.liveById(shareId);
      return share ? { share: withToken(share), views: shares.views(shareId) } : null;
    },

    tokenForShare(shareId) {
      const row = shares.byId(shareId);
      return row && !row.revoked_at ? tokenOf(row) : null;
    },

    ...delegateMethods(shares, ['countLive', 'liveAnalysisIds']),
  };
}
