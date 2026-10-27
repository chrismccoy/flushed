import { navFor } from '../config/navigation.js';
import { isAdmin } from '../domain/roles.js';

function lazy(target, name, compute) {
  let done = false;
  let value;
  Object.defineProperty(target, name, {
    enumerable: true,
    configurable: true,
    get() {
      if (!done) {
        value = compute();
        done = true;
      }
      return value;
    },
  });
}

export function avatarInitial(name) {
  const [first = ''] = String(name ?? '');
  return first.toUpperCase();
}

export function pageLocals({ creditsService, resultsService, sharesService }) {
  return (req, res, next) => {
    res.locals.user = req.user;
    lazy(res.locals, 'avatarInitial', () => avatarInitial(res.locals.user?.display_name));
    const currentPath = req.path;
    res.locals.currentPath = currentPath;
    lazy(res.locals, 'balance', () => (req.user ? creditsService.balance(req.user.id) : null));
    lazy(res.locals, 'navCounts', () => {
      if (!req.user) return {};
      const counts = { trash: resultsService.countTrashed(req.user.id) };
      if (isAdmin(req.user)) counts.shares = sharesService.countLive();
      return counts;
    });
    lazy(res.locals, 'nav', () =>
      navFor(req.user).map((group) => ({
        ...group,
        links: group.links.map((link) => ({
          ...link,
          on: currentPath === link.href,
          badge: link.badgeKey ?? null,
          count: link.badgeKey ? (res.locals.navCounts[link.badgeKey] ?? 0) : 0,
        })),
      })),
    );
    next();
  };
}
