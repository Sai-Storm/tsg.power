-- ============================================================================
-- National ID card pictures: only the person and the admin.
-- ============================================================================
create temp table nid as select
  (select id from public.staff where profile_id = '00000000-0000-0000-0000-0000000000b1' and deleted_at is null limit 1) as b1,
  (select id from public.staff where profile_id = '00000000-0000-0000-0000-0000000000b2' and deleted_at is null limit 1) as b2;
grant select on nid to authenticated;

select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select tests.eq('staff save the front of their own card',
  public.set_national_id((select b1 from nid), 'front', (select b1 from nid)::text || '/national-id-front-1.jpg') ->> 'front',
  (select b1 from nid)::text || '/national-id-front-1.jpg');
select tests.eq('one side stored', (select national_id from public.v_staff where id = (select b1 from nid)), 'Back missing');
select public.set_national_id((select b1 from nid), 'back', (select b1 from nid)::text || '/national-id-back-1.jpg');
select tests.eq('both sides stored', (select national_id from public.v_staff where id = (select b1 from nid)), 'Front & back');
select tests.eq('a new picture returns the old one to delete',
  public.set_national_id((select b1 from nid), 'front', (select b1 from nid)::text || '/national-id-front-2.jpg') ->> 'old_path',
  (select b1 from nid)::text || '/national-id-front-1.jpg');
select tests.throws('not into another folder', format('select public.set_national_id(%L, %L, %L)', (select b1 from nid), 'front', (select b2 from nid)::text || '/x.jpg'), 'folder');
select tests.throws('not for a colleague', format('select public.set_national_id(%L, %L, %L)', (select b2 from nid), 'front', (select b2 from nid)::text || '/x.jpg'), 'Only the staff member or the administrator');
select tests.throws('only front or back', format('select public.set_national_id(%L, %L, null)', (select b1 from nid), 'middle'), 'front or the back');
select tests.ok('staff open files in their own folder', public.can_manage_staff_document((select b1 from nid)::text || '/national-id-front-2.jpg'));
select tests.ok('staff cannot open a colleague''s files', not public.can_manage_staff_document((select b2 from nid)::text || '/national-id-front.jpg'));
reset role;

select tests.login('00000000-0000-0000-0000-0000000000b2');
set role authenticated;
select tests.ok('a colleague does not see the pictures', (select national_id_front is null and national_id is null from public.v_staff where id = (select b1 from nid)));
reset role;

select tests.login('00000000-0000-0000-0000-0000000000f1');
set role authenticated;
select tests.ok('finance does not see the pictures', coalesce((select national_id_front is null from public.v_staff where id = (select b1 from nid)), true));
select tests.ok('finance cannot open the files', not public.can_manage_staff_document((select b1 from nid)::text || '/national-id-front-2.jpg'));
reset role;

select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select tests.eq('the admin sees the pictures', (select national_id_front from public.v_staff where id = (select b1 from nid)), (select b1 from nid)::text || '/national-id-front-2.jpg');
select tests.ok('the admin opens the files', public.can_manage_staff_document((select b1 from nid)::text || '/national-id-front-2.jpg'));
select tests.eq('the admin stores a card for someone', public.set_national_id((select b2 from nid), 'back', (select b2 from nid)::text || '/national-id-back-9.jpg') ->> 'back', (select b2 from nid)::text || '/national-id-back-9.jpg');
select tests.eq('the admin removes a side', public.set_national_id((select b1 from nid), 'back', null) ->> 'old_path', (select b1 from nid)::text || '/national-id-back-1.jpg');
select tests.eq('status after removing', (select national_id from public.v_staff where id = (select b1 from nid)), 'Back missing');
select tests.eq('nobody stored yet', (select national_id from public.v_staff where profile_id = '00000000-0000-0000-0000-0000000000a1'), 'Not stored');
reset role;
select tests.ok('schema version 20261231600000 or later', public.schema_version() >= '20261231600000');
