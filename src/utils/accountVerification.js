async function requiresVerification(response) {
  if (response?.status !== 403) return false

  const data = response.data instanceof Blob
    ? await response.data.text().then(JSON.parse).catch(() => null)
    : response.data
  return (data?.code ?? data?.error?.code) === 'step_up_required'
}

// The server decides whether the current session already has a recent proof.
export async function withAccountVerification(operation, verify, purpose) {
  try {
    const response = await operation()
    if (!await requiresVerification(response)) return response
  } catch (failure) {
    if (!await requiresVerification(failure?.response)) throw failure
  }
  if (!await verify(purpose)) return null
  return operation()
}
