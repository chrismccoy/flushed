export const ADMIN = Object.freeze({ email: 'admin@e2e.test', password: 'e2e admin password', name: 'E2E Admin' });

export const USERS = Object.freeze({
  front: { email: 'front@e2e.test', password: 'front user password', name: 'Front User', credits: 50 },
  queue: { email: 'queue@e2e.test', password: 'queue user password', name: 'Queue User', credits: 50 },
  plain: { email: 'plain@e2e.test', password: 'plain user password', name: 'Plain User', credits: 0 },
  trash: { email: 'trash@e2e.test', password: 'trash user password', name: 'Trash User', credits: 20 },
  share: { email: 'share@e2e.test', password: 'share user password', name: 'Share User', credits: 20 },
});
