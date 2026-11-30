export type Role = 'owner' | 'manager' | 'store' | 'department' | 'closing' | 'closing_staff' | 'accounts';
export interface Profile { id: string; full_name: string; phone: string | null; email: string | null; role: Role; extra_language: string | null; active: boolean; photo?: string | null; setup_done_at?: string | null; }
export interface Location { id: number; code: string; name: string; kind: 'store' | 'department'; sort: number; active: boolean; personal?: boolean; }
export interface Category { id: number; code: string; name: string; sort: number; }
export interface Unit { code: string; name: string; kind: 'weight' | 'volume' | 'count'; decimals: number; }
export interface Item {
  id: number; name: string; local_names: Record<string, string>; category_id: number; unit: string;
  purchase_unit: string | null; purchase_factor: number | null; quick_amounts: number[]; photo_path: string | null;
  count_frequency: 'daily' | 'weekly'; tolerance_pct: number; last_cost: number | null; active: boolean;
  base_unit?: string | null; counts_as?: string | null; show_as?: string | null; pack_name?: string | null; pack_size?: number | null;
  pieces_per_pack?: number | null; slices_per_pack?: number | null; weight_per_pack_g?: number | null; wastage_pct?: number | null;
  usable_gas_g?: number | null; receiving_tolerance_g?: number | null; opening_base?: number | null;
}
export interface Vendor {
  bill_monthly?: boolean;
  bill_chase_dow?: number | null;
  bill_chase_hour?: number;
  id: string; name: string; code: string | null; category: string | null; contact_person: string | null; phone: string | null;
  whatsapp: string | null; email: string | null; address: string | null; gst: string | null; credit_days: number | null;
  bank_name: string | null; bank_account: string | null; ifsc: string | null; upi: string | null; active: boolean; remarks: string | null; qr_path?: string | null; sends_po_whatsapp?: boolean;
}
export interface BillRow {
  id: string; vendor_id: string; vendor_name: string; bill_number: string | null; order_date: string | null; received_date: string | null;
  amount: number; status: string; paid: number; balance: number; payment_status: string; due_date: string | null;
}
export const ROLE_LABEL: Record<Role, string> = {
  owner: 'Owner', manager: 'Manager', store: 'Store', department: 'Department staff', closing: 'Closing manager', closing_staff: 'Closing staff', accounts: 'Accounts'
};
export const LANGUAGES: Record<string, string> = {
  hi: 'हिंदी (Hindi)', as: 'অসমীয়া (Assamese)', bn: 'বাংলা (Bengali)', kn: 'ಕನ್ನಡ (Kannada)', ta: 'தமிழ் (Tamil)',
  ml: 'മലയാളം (Malayalam)', te: 'తెలుగు (Telugu)', ne: 'नेपाली (Nepali)', or: 'ଓଡ଼ିଆ (Odia)'
};

export interface Group { id: number; code: string; name: string; icon: string | null; sort: number; }
export interface DeptItem {
  id: number; name: string; local_names: Record<string, string> | null; group_id: number | null; unit: string;
  pack_note: string | null; quick_amounts: number[] | null; photo_path: string | null;
  show_as?: string | null; purchase_factor?: number | null; base_unit?: string | null;
}
export interface IndentRec { id: string; location_id: number; for_date: string; status: 'draft' | 'submitted' | 'locked' | 'cancelled'; submitted_at: string | null; nothing_needed: boolean; first_submitted_at?: string | null; late?: boolean; outcome?: string | null; missed_reason?: string | null; reopen_until?: string | null; }
export interface Usual { item_id: number; usual: number; last_qty: number; runs: number; }
export interface SosAlert {
  id: string; location_id: number; raised_by: string; item_id: number | null; item_ids?: number[]; issue_id?: string | null; issued_at?: string | null; auto_closed?: boolean; extended_minutes?: number; item_qtys?: Record<string, number>; item_replies?: Record<string, { status: 'now' | 'wait' | 'none'; eta: number | null }>; note: string; created_at: string;
  acked_by: string | null; acked_at: string | null; eta_minutes: number | null; resolved_at: string | null;
}
export interface Contact { full_name: string; phone: string; role: Role; }
export interface IndentReason { id: number; kind: 'more' | 'missed'; label: string; active: boolean; sort: number; }
export const REASONS = ['Guests or event', 'Running low', 'Spoiled or wasted', 'New dish', 'Other'];
export const SOS_AFTER_SECONDS = 120;

export interface MenuItem {
  id: number; name: string; pos_name: string | null; price: number | null; menu_page: string | null; menu_group: string | null;
  location_id: number | null; status: 'active' | 'inactive'; needs_check: boolean; note: string;
}
export interface MenuCombo { id: number; name: string; price: number | null; grp: string | null; parts: string; status: 'active' | 'inactive'; note: string; }
export interface Rule {
  key: string; label: string; description: string; group_name: string; kind: 'number' | 'percent' | 'time' | 'text' | 'money';
  unit: string; value: unknown; wired: boolean; money: boolean; sort: number; why: string; updated_at: string;
}
export interface RuleHist { id: number; key: string; value: unknown; effective_from: string; set_at: string; note: string; }
export interface Notice { action_label?: string | null; files?: { path: string; name: string; size: number; type: string }[] | null; id: string; title: string; body: string; location_ids: number[] | null; profile_ids?: string[] | null; roles?: string[] | null; send_at?: string; pinned: boolean; expires_at: string | null; created_at: string; }
export interface AlertRow { id: string; level: 'urgent' | 'today' | 'fyi'; title: string; body: string; created_at: string; location_id: number | null; source: string; drop_status?: string | null; drop_reason?: string | null; drop_note?: string | null; }
export interface Signup { id: string; full_name: string; phone: string; location_ids: number[]; selfie: string | null; created_at: string; }
