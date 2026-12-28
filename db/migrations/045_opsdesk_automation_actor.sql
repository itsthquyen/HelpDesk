-- SPDX-FileCopyrightText: 2026 TLU-OpenCoreSQN
-- SPDX-License-Identifier: Apache-2.0
-- Tên hiển thị của tự động hóa trong lịch sử phiếu đổi theo tên sản phẩm OpsDesk.
-- Chỉ áp cho sự kiện mới; lịch sử đã ghi không bị sửa.
CREATE OR REPLACE FUNCTION private.event_actor_name() RETURNS text
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT CASE WHEN current_setting('role',true)='ticket_automation' THEN 'OpsDesk automation'
 ELSE left(coalesce(private.claims()->>'preferred_username',private.claims()->>'sub','Migration'),255) END
$$;
