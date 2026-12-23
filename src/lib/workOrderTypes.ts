/**
 * Master list of all possible Work Order (WO) Types in WinGrow
 */
export const WORK_ORDER_TYPES = [
  'Additional Bids',
  'Allow Access',
  'At Cost Exception',
  'Bid Approval',
  'Bid Request',
  'Bid Request- Tenant Occupied',
  'Cash for Keys',
  'Continuing REO Services',
  'Convey Maintenance',
  'De-Winterization',
  'Deed In-Lieu',
  'Eviction',
  'Exception',
  'Field Visit',
  'Final Secure',
  'Fire hazard',
  'Fire Report',
  'Grass re-cut',
  'Hazard - EOB Request',
  'Hazard Inspection',
  'Initial Grass Cut',
  'Initial REO Service',
  'Initial Secure',
  'Insurance Loss Draft Inspection',
  'Lawn Maintenance',
  'Leaf Removal',
  'Lending Condition',
  'Maid Service',
  'Maintenance',
  'Meet and Greet',
  'No Charge Order',
  'Obtain 3rd Party Bid',
  'P&P INVESTOR ALLOWABLES',
  'Photo Request',
  'Pre-Sale Convey Review',
  'Re-secure',
  'Re-verify ICC',
  'Re-Winterization',
  'RENO Bid Request',
  'Repair',
  'Routine Inspection - CS',
  'Shrubs Trimming',
  'Snow Removal',
  'Special Request',
  'Verify ICC',
  'Verify Occupancy',
  'Verify Utilities',
  'Violation',
  'Winterization',
  'Yard Maintenance',
] as const;

export type WorkOrderType = (typeof WORK_ORDER_TYPES)[number];

/**
 * Checks if a work type is considered seasonal.
 * Rule: Only Grass Cut (including Grass re-cut, Initial Grass Cut) and Snow Removal are seasonal.
 */
export function isSeasonalWorkType(type?: string | null): boolean {
  if (!type) return false;
  const lower = type.toLowerCase();
  return lower.includes('grass') || lower.includes('snow');
}
