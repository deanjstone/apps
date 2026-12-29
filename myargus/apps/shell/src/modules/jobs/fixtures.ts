import type { Role, RoleDetail } from './lib/roles'

export const role = (overrides: Partial<Role> = {}): Role => ({
  id: 'a05000000000000002',
  title: 'ICT Support Manager: Service Desk',
  agency: 'Department of Examples',
  classification: 'G6',
  positionNumber: 'POS/00001/26',
  closingDate: '2026-11-04',
  officeArrangement: 'Flexible',
  locations: 'Example City',
  salary: '$99,733 to $112,431',
  fitScore: 4,
  status: 'discovered',
  source: 'https://jobs.example.invalid/s/job-details?Id=a05000000000000002',
  discoveredOn: '2026-10-02',
  ...overrides,
})

export const NOTE = `---
created: 2026-10-02
type: work/job-discovery
source: https://jobs.example.invalid/s/job-details?Id=a05000000000000002
agency: Department of Examples
status: discovered
tags:
  - work
  - discovery
---

# ICT Support Manager: Service Desk

Department of Examples · closes 2026-11-04 · Flexible · Example City · [Listing](https://jobs.example.invalid/s/job-details?Id=a05000000000000002)

## Fit: 4/5

Strong service-desk leadership match with minor gaps in vendor management.

**Strongest matches**
- Ran a 40-seat service desk
- ITIL certified

**Gaps**
- No background check

> [!quote]- Listing
> Office arrangement: Flexible.
>
> Lead the service desk.
`

export const detail = (overrides: Partial<RoleDetail> = {}): RoleDetail => ({
  ...role(),
  body: NOTE,
  syncedAt: '2026-10-31T01:30:00.000Z',
  ...overrides,
})
