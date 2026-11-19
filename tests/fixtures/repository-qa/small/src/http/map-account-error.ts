export function mapAccountError(reason: "disabled_account") {
  return { status: 403, code: reason };
}
