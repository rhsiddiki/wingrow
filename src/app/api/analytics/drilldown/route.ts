import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, isAdmin } from '@/lib/auth';
import { getDb } from '@/lib/db';

export async function POST(req: NextRequest) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!isAdmin(user.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const db = getDb();
  try {
    const body = await req.json();
    const { filterField, filterValue, department } = body;

    let query = `
      SELECT 
        wo.id,
        wo.wo_number,
        wo.status,
        wo.cancellation_status,
        wo.priority,
        wo.work_type,
        wo.address,
        wo.city,
        wo.state,
        wo.zip,
        wo.invoice_amount,
        wo.due_date,
        wo.created_at,
        c.name as client_name,
        l.name as llc_name,
        bdo.name as bdo_name,
        cro.name as cro_name
      FROM work_orders wo
      LEFT JOIN clients c ON wo.client_id = c.id
      LEFT JOIN llcs l ON wo.llc_id = l.id
      LEFT JOIN users bdo ON wo.assigned_bdo_id = bdo.id
      LEFT JOIN users cro ON wo.assigned_cro_id = cro.id
      WHERE 1=1
    `;
    const params: any[] = [];

    const dept = department || user.department;
    if (dept && dept !== 'ALL') {
      query += ` AND (wo.department = ? OR (wo.department IS NULL AND ? = 'PRESERVATION'))`;
      params.push(dept, dept);
    }

    if (filterField && filterValue) {
      const val = String(filterValue).trim();
      if (filterField.toLowerCase().includes('llc')) {
        query += ` AND (l.name LIKE ? OR wo.llc_id = ?)`;
        params.push(`%${val}%`, isNaN(Number(val)) ? -1 : Number(val));
      } else if (filterField.toLowerCase().includes('client')) {
        query += ` AND (c.name LIKE ? OR wo.client_id = ?)`;
        params.push(`%${val}%`, isNaN(Number(val)) ? -1 : Number(val));
      } else if (filterField.toLowerCase().includes('status')) {
        query += ` AND (wo.status LIKE ? OR wo.cancellation_status LIKE ?)`;
        params.push(`%${val}%`, `%${val}%`);
      } else if (filterField.toLowerCase().includes('type')) {
        query += ` AND wo.work_type LIKE ?`;
        params.push(`%${val}%`);
      } else if (filterField.toLowerCase().includes('bdo')) {
        query += ` AND bdo.name LIKE ?`;
        params.push(`%${val}%`);
      } else if (filterField.toLowerCase().includes('cro')) {
        query += ` AND cro.name LIKE ?`;
        params.push(`%${val}%`);
      } else {
        query += ` AND (wo.wo_number LIKE ? OR wo.address LIKE ? OR l.name LIKE ? OR c.name LIKE ?)`;
        params.push(`%${val}%`, `%${val}%`, `%${val}%`, `%${val}%`);
      }
    }

    query += ` ORDER BY wo.created_at DESC LIMIT 100`;

    const workOrders = db.prepare(query).all(...params);
    return NextResponse.json({ workOrders, total: workOrders.length });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
