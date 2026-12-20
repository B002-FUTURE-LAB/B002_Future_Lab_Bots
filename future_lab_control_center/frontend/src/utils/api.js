export const apiUrl = (path) => (
  `http://${typeof window !== 'undefined' ? window.location.hostname || 'localhost' : 'localhost'}:8000/api/v1/${path}`
);

export const getJson = async (path) => {
  try {
    const res = await fetch(apiUrl(path));
    return res.ok ? await res.json() : null;
  } catch (e) {
    return null;
  }
};

/* Chama o servidor e devolve { ok, data, message }; nunca lança erro. */
export const send = async (path, method = 'POST', body) => {
  try {
    const res = await fetch(apiUrl(path), {
      method,
      ...(body !== undefined ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})
    });
    const data = await res.json().catch(() => ({}));
    const detail = data.detail || data.message;
    return { ok: res.ok, data, message: typeof detail === 'string' ? detail : null };
  } catch (e) {
    return { ok: false, data: null, message: null };
  }
};

export const formatDate = (iso, lang) => {
  const date = iso ? new Date(iso) : null;
  if (!date || Number.isNaN(date.getTime())) return null;
  return date.toLocaleString(lang === 'en' ? 'en-GB' : 'pt-BR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};
