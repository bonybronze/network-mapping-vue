// The server decides whether the current session already has a recent proof.
export async function withAccountVerification(operation, verify, purpose) {
  const response = await operation()
  if (response.status !== 403 || response.data?.error?.code !== 'step_up_required') return response
  if (!await verify(purpose)) return null
  return operation()
}
