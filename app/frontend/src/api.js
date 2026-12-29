export class ApiError extends Error {
  constructor(message, status = 0) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

function formatDetail(detail) {
  if (!detail) return ''
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) {
    return detail
      .map((item) => {
        const field = Array.isArray(item?.loc) ? item.loc.filter((x) => x !== 'body').join('.') : ''
        const msg = item?.msg || ''
        return field ? `${field}: ${msg}` : msg
      })
      .join('; ')
  }
  if (typeof detail === 'object' && detail.message) return detail.message
  return ''
}

async function request(path, options = {}) {
  let resp
  try {
    resp = await fetch(path, options)
  } catch {
    throw new ApiError('Keine Verbindung zum Server.', 0)
  }
  let data = null
  if (resp.status !== 204) {
    const contentType = resp.headers.get('content-type') || ''
    if (contentType.includes('application/json')) {
      try { data = await resp.json() } catch { data = null }
    } else {
      try {
        const text = await resp.text()
        data = text && text.length < 500 ? text : null
      } catch { data = null }
    }
  }
  if (!resp.ok) {
    const detail = data && typeof data === 'object' ? data.detail : data
    const message = formatDetail(detail) || `Fehler ${resp.status}`
    throw new ApiError(message, resp.status)
  }
  return data
}

function json(method, body) {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
}

export const api = {
  meta: () => request('/api/meta'),
  categories: () => request('/api/categories'),
  settings: () => request('/api/settings'),
  saveGoogleKey: (apiKey) => request('/api/settings/google3d', json('PUT', { api_key: apiKey })),
  clearGoogleKey: () => request('/api/settings/google3d', { method: 'DELETE' }),

  places: () => request('/api/places'),
  createPlace: (data) => request('/api/places', json('POST', data)),
  updatePlace: (id, data) => request(`/api/places/${id}`, json('PATCH', data)),
  deletePlace: (id) => request(`/api/places/${id}`, { method: 'DELETE' }),
  restoreCatalog: () => request('/api/places/restore-catalog', { method: 'POST' }),
  placeFromUrl: (url) => request('/api/places/from-url', json('POST', { url })),
  geocode: (q) => request(`/api/geocode?q=${encodeURIComponent(q)}`),

  shows: () => request('/api/shows'),
  show: (id) => request(`/api/shows/${id}`),
  createShow: (data) => request('/api/shows', json('POST', data)),
  updateShow: (id, data) => request(`/api/shows/${id}`, json('PATCH', data)),
  deleteShow: (id) => request(`/api/shows/${id}`, { method: 'DELETE' }),
  duplicateShow: (id) => request(`/api/shows/${id}/duplicate`, { method: 'POST' }),
  publicShow: (slug) => request(`/api/show/${encodeURIComponent(slug)}`),
}
