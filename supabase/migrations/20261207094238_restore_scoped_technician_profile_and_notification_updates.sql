
-- Allow technicians to edit only their own editable profile fields.
-- Sensitive ownership and publication fields remain unavailable to client updates.
GRANT UPDATE (name, phone, city, areas, categories, description, photos, updated_at)
ON TABLE public.technician_profiles TO authenticated;

-- Allow technicians to mark only their own notifications as read.
GRANT UPDATE (read_at)
ON TABLE public.technician_notifications TO authenticated;

