-- 윙스팜 발주 시스템 (수강생 전용, 예치금 차감)
-- Supabase 대시보드 → SQL Editor 에 통째로 붙여 넣고 Run. 여러 번 실행해도 안전하다.
-- 서버(service_role)만 읽고 쓴다: RLS 를 켜고 정책을 만들지 않아 브라우저(anon)는 접근 불가.

create table if not exists b2b_students (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,            -- 관리자가 발급하는 로그인 코드
  name text not null,
  phone text not null default '',
  memo text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists b2b_orders (
  id text primary key,                  -- 예: WF-20261205-4821
  student_id uuid not null references b2b_students(id),
  created_at timestamptz not null default now(),
  status text not null default '발주완료', -- 발주완료 · 출고중 · 배송완료 · 취소
  receiver jsonb not null,              -- { name, phone, zipcode, address, addressDetail }
  items jsonb not null,                 -- [{ productId, productName, optionName, qty, price, tax, shipping }]
  goods_total integer not null,
  shipping_fee integer not null,
  total integer not null,
  memo text not null default '',
  request_date date,
  external jsonb,                       -- 쿠팡에서 온 주문: { channel, orderId, shipmentBoxId, vendorItemId }
  carrier text,
  tracking_no text,
  shipped_at timestamptz,
  canceled_at timestamptz
);
create index if not exists b2b_orders_student_idx on b2b_orders (student_id, created_at desc);
create unique index if not exists b2b_orders_external_idx on b2b_orders ((external->>'channel'), (external->>'shipmentBoxId'), (external->>'vendorItemId'))
  where external is not null and status <> '취소';

-- 예치금 장부: 잔액 = amount 합계 (충전 +, 발주 -, 취소 환불 +)
create table if not exists b2b_wallet (
  id bigserial primary key,
  student_id uuid not null references b2b_students(id),
  amount integer not null,
  kind text not null,                   -- charge · order · refund · adjust
  order_id text,
  memo text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists b2b_wallet_student_idx on b2b_wallet (student_id, created_at desc);

alter table b2b_students enable row level security;
alter table b2b_orders enable row level security;
alter table b2b_wallet enable row level security;

-- 발주 + 예치금 차감을 한 번에 (동시에 두 번 눌러도 잔액보다 많이 빠지지 않게 수강생별 잠금)
create or replace function b2b_place_order(p_student uuid, p_order jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  bal integer;
  amt integer := (p_order->>'total')::integer;
  oid text := p_order->>'id';
begin
  perform pg_advisory_xact_lock(hashtextextended(p_student::text, 0));
  select coalesce(sum(amount), 0) into bal from b2b_wallet where student_id = p_student;
  if bal < amt then
    raise exception 'INSUFFICIENT_BALANCE:%', bal;
  end if;
  insert into b2b_orders (id, student_id, receiver, items, goods_total, shipping_fee, total, memo, request_date, external)
  values (oid, p_student, p_order->'receiver', p_order->'items', (p_order->>'goods_total')::integer,
          (p_order->>'shipping_fee')::integer, amt, coalesce(p_order->>'memo', ''),
          nullif(p_order->>'request_date', '')::date, p_order->'external');
  insert into b2b_wallet (student_id, amount, kind, order_id) values (p_student, -amt, 'order', oid);
  return jsonb_build_object('id', oid, 'balance', bal - amt);
end $$;

-- 발주 취소 + 예치금 환불 (이미 취소된 주문은 다시 환불하지 않는다)
create or replace function b2b_cancel_order(p_order text, p_memo text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o b2b_orders;
begin
  select * into o from b2b_orders where id = p_order for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if o.status = '취소' then return jsonb_build_object('id', o.id, 'already', true); end if;
  if o.status in ('출고중', '배송완료') then raise exception 'ALREADY_SHIPPED'; end if;
  update b2b_orders set status = '취소', canceled_at = now() where id = p_order;
  insert into b2b_wallet (student_id, amount, kind, order_id, memo) values (o.student_id, o.total, 'refund', o.id, p_memo);
  return jsonb_build_object('id', o.id, 'refunded', o.total);
end $$;

revoke all on function b2b_place_order(uuid, jsonb) from public, anon, authenticated;
revoke all on function b2b_cancel_order(text, text) from public, anon, authenticated;
