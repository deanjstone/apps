export const ENTITY_TYPE_STYLES: Record<string, string> = {
  PER:     'bg-muted text-muted-foreground border-border',
  ORG:     'bg-muted text-muted-foreground border-border',
  LOC:     'bg-success/10 aria-pressed:bg-success/10 hover:bg-success/10 text-success hover:text-success border-success/30',
  TECH:    'bg-primary/10 aria-pressed:bg-primary/10 hover:bg-primary/10 text-primary hover:text-primary border-primary/30',
  PROJECT: 'bg-primary/10 aria-pressed:bg-primary/10 hover:bg-primary/10 text-primary hover:text-primary border-primary/30',
  MISC:    'bg-muted text-muted-foreground border-border',
}

export const ENTITY_TYPE_ORDER = ['TECH', 'PROJECT', 'PER', 'ORG', 'LOC', 'MISC']

export function entityTypeStyle(type: string): string {
  return ENTITY_TYPE_STYLES[type] ?? ENTITY_TYPE_STYLES.MISC
}
