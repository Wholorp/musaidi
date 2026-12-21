// تبويبات موحّدة. كل عنصر إما رابط (to) أو مفتاح (key) مع onChange.
// groups: تبويبات مجموعة تحت عناوين صغيرة، مثل أقسام المالية.
import { NavLink } from 'react-router-dom';

const itemClass = (active, fill) =>
  `${fill ? 'flex-1 sm:flex-none justify-center' : 'shrink-0'} h-10 px-3 sm:px-3.5 rounded-lg flex items-center gap-2 text-sm transition whitespace-nowrap ${
    active ? 'bg-brand/15 text-white' : 'text-white/55 hover:text-white hover:bg-white/[0.04]'
  }`;

function Item({ item, value, onChange, fill }) {
  const Icon = item.icon;
  const body = (
    <>
      {Icon && <Icon size={16} strokeWidth={1.75} className="shrink-0" />}
      <span>{item.label}</span>
      {item.badge != null && <span className="tabular text-xs text-white/40">{item.badge}</span>}
    </>
  );
  if (item.to) {
    return (
      <NavLink to={item.to} end={item.end} role="tab" className={({ isActive }) => itemClass(isActive, fill)}>
        {body}
      </NavLink>
    );
  }
  return (
    <button type="button" role="tab" aria-selected={value === item.key} onClick={() => onChange(item.key)} className={itemClass(value === item.key, fill)}>
      {body}
    </button>
  );
}

export default function Tabs({ items, groups, value, onChange, label }) {
  const sets = groups || [{ items }];
  // تبويبات قليلة بدون مجموعات تتوزع على عرض الجوال، والكثيرة تنسحب بالعرض
  const fill = !groups;
  return (
    <div role="tablist" aria-label={label} className="no-scrollbar flex items-end gap-1 overflow-x-auto pb-1 -mx-1 px-1 border-b border-white/5">
      {sets.map((g, i) => (
        <div key={g.label || i} className={`flex flex-col gap-1 ${fill ? 'flex-1 sm:flex-none' : ''} ${i ? 'ps-2 ms-1 border-s border-white/5' : ''}`}>
          {g.label && <span className="text-[11px] text-white/35 px-1">{g.label}</span>}
          <div className="flex gap-1">
            {g.items.map((item) => <Item key={item.key || item.to} item={item} value={value} onChange={onChange} fill={fill} />)}
          </div>
        </div>
      ))}
    </div>
  );
}
