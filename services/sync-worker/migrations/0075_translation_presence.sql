-- صوت الشخصية الثابت في العمل كله: lord (شرير أو صاحب هيبة) أو inhuman. أول ما يثبت يبقى. توسيع فقط.
ALTER TABLE translation_characters ADD COLUMN presence TEXT;
-- عمل هادئ لا يتغير خطه أصلًا
ALTER TABLE translation_profiles ADD COLUMN quiet INTEGER NOT NULL DEFAULT 0;
