export function fakeResponse() {
  const out = { view: null, headers: {} };
  const res = {
    headersSent: false,
    locals: {},
    status(code) {
      out.status = code;
      return this;
    },
    render(view, locals, done) {
      if (view.startsWith('layouts/')) {
        out.layout = view;
        out.page = locals.page;
      } else {
        out.view = view;
        out.locals = locals;
      }
      if (done) return done(null, `rendered ${view}`);
      return `rendered ${view}`;
    },
    json(body) {
      out.body = body;
      return this;
    },
    setHeader(name, value) {
      out.headers[name] = value;
      return this;
    },
  };
  return { res, out };
}
