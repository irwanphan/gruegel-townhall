REVOKE ALL ON FUNCTION public.weekly_report(date) FROM anon;
REVOKE ALL ON FUNCTION public.weekly_report(date) FROM public;
GRANT EXECUTE ON FUNCTION public.weekly_report(date) TO authenticated;