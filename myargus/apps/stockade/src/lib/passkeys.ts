import { appUrl } from '@/lib/links'

// Passkeys are managed in the shell, not here. appUrl ends in a slash; /settings/passkeys is
// not a registered route yet (frontend links.json lists only the shell's plans routes).
export const PASSKEYS_URL = `${appUrl('shell')}settings/passkeys`
