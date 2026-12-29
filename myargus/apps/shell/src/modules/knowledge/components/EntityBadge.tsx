import type { Entity } from '../types'
import { Badge } from '@/components/ui/badge'
import { ModuleLink } from '../lib/module-base'
import { entityTypeStyle } from '../lib/entity-styles'

interface Props {
  entity: Entity
}

export default function EntityBadge({ entity }: Props) {
  return (
    <ModuleLink to={`/entity/${entity.id}`}>
      <Badge
        variant="outline"
        className={`gap-1 text-[10px] font-medium hover:brightness-125 transition-all ${entityTypeStyle(entity.type)}`}
      >
        <span className="opacity-50 uppercase tracking-wide text-[8px]">{entity.type}</span>
        <span>{entity.label}</span>
      </Badge>
    </ModuleLink>
  )
}
