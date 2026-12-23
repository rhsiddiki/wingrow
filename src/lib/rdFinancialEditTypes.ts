export const RD_FINANCIAL_FIELDS = {
  client_invoice_amount: 'Invoiced Amount to Client',
  contractor_payment: 'Contractor Payment',
  invoice_amount: 'Approval Amount',
} as const;

export type RdFinancialField = keyof typeof RD_FINANCIAL_FIELDS;

export interface RdFinancialEditRequest {
  id: number;
  wo_id: number;
  wo_number: string;
  address: string;
  field_name: RdFinancialField;
  old_amount: number | null;
  proposed_amount: number;
  reason: string;
  requested_by_id: number;
  requested_by_name: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  reviewed_by_name: string | null;
  reviewed_at: string | null;
  review_notes: string | null;
  created_at: string;
}

export function canReviewRdFinancialEdits(user: { role: string; department?: string }) {
  return user.role === 'SUPER_ADMIN' || (user.department === 'RESIDENTIAL_DEVELOPMENT' &&
    ['HOD', 'MANAGER', 'BDO_MANAGER'].includes(user.role));
}
