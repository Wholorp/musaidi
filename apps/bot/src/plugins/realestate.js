// Rental properties: buildings, units with tenants and rent, received rent, and deleting a wrong entry.
// On only with REAL_ESTATE=on; it goes through the same finance webhook.
import { actor, money, today } from './shared.js';

const KINDS = { property: 'العقار', unit: 'الوحدة', payment: 'استلام الدفعة' };

export function realEstateTools({ finance, config, ...ctx }) {
  const { act, read } = actor(ctx, 'realestate', 'تعذر الوصول لقسم العقارات.');
  return {
    realestate_status: () => read(() => finance.realEstate()),
    property_save: ({ id, name, city }) =>
      act(() => finance.saveProperty({ id, name, city }), () => (id ? `عدلت العقار رقم ${id}` : `أضفت عقار ${name}`)),
    unit_save: (unit) =>
      act(
        () => finance.saveUnit(unit),
        (r) => (unit.id
          ? `عدلت الوحدة رقم ${unit.id}`
          : `أضفت ${unit.label} في ${r.property ?? unit.property}${unit.tenant_name ? ` للمستأجر ${unit.tenant_name}` : ''}${unit.rent ? ` بإيجار ${money(unit.rent)}` : ''}`),
      ),
    rent_paid: ({ unit_id, due_date, amount, date }) =>
      act(
        () => finance.payRent({ unit_id, due_date, amount, date: date || today(config) }),
        (r) => `سجلت استلام إيجار الوحدة رقم ${unit_id} عن دفعة ${r.due_date ?? due_date}، وانضاف دخل في المالية`,
      ),
    realestate_delete: ({ kind, id }) =>
      act(() => finance.deleteRealEstate({ kind, id }), () => `حذفت ${KINDS[kind] ?? kind} رقم ${id}`),
  };
}
