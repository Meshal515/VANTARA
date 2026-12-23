-- كل عملية مزامنة كانت تكتب صفين زائدين لفهرسين لا يقرؤهما أي استعلام (D1 تعدّ كتابة الفهرس صفًا، والمجاني 100 ألف
-- يوميًا). البحث كله بـop_id (المفتاح الأساسي) أو بالحساب (applied_ops_user). لا تُحذف بيانات.
DROP INDEX IF EXISTS applied_ops_applied_at;
DROP INDEX IF EXISTS idx_op_claims_claimed_at;
