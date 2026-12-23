export interface ContractorAssignment {
  contractor_id: number | null;
  name: string;
  trade: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  is_primary: number;
  role: string | null;
}

export class ContractorValidationError extends Error {}

function optionalText(value: unknown, label: string): string | null {
  if (value == null) return null;
  if (typeof value !== 'string') throw new ContractorValidationError(`${label} must be text.`);
  return value.trim() || null;
}

// Accept both UI aliases and database field names at every assignment entry point.
export function normalizeWoContractors(value: unknown): ContractorAssignment[] {
  if (!Array.isArray(value)) throw new ContractorValidationError('Contractors must be a list.');
  return value.map((entry: unknown, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new ContractorValidationError(`Contractor ${index + 1} must include a name.`);
    }
    const c = entry as Record<string, unknown>;
    const name = optionalText(c.contractor_name, 'Contractor name') || optionalText(c.name, 'Contractor name');
    if (!name) throw new ContractorValidationError(`Contractor ${index + 1} needs a contractor or crew name.`);
    const contractorId = c.contractor_id == null || c.contractor_id === '' ? null : Number(c.contractor_id);
    if (contractorId !== null && ((typeof c.contractor_id !== 'number' && typeof c.contractor_id !== 'string') || !Number.isSafeInteger(contractorId) || contractorId <= 0)) {
      throw new ContractorValidationError(`Contractor ${index + 1} has an invalid saved contractor ID.`);
    }
    return {
      contractor_id: contractorId,
      name,
      phone: optionalText(c.contractor_phone, 'Contractor phone') || optionalText(c.phone, 'Contractor phone'),
      trade: optionalText(c.trade, 'Trade'),
      email: optionalText(c.email, 'Email'),
      notes: optionalText(c.notes, 'Notes'),
      role: optionalText(c.role, 'Role'),
      is_primary: c.is_primary == null ? (index === 0 ? 1 : 0) : (c.is_primary === true || c.is_primary === 1 ? 1 : 0),
    };
  });
}
