-- Seed: ONLY records whose source page or document URL was actually retrieved during
-- the audit build. Every row is deliberately IMPORTED / DISCOVERED, never VERIFIED:
-- we confirmed that a model or document EXISTS, not that any specification is correct.
-- No timing values, no error codes, no measurements are seeded (none were verified).

INSERT INTO manufacturers (id, name, slug, country, official_url, brand_notes, status) VALUES
 ('mfr-juki','JUKI CORPORATION','juki','JP','https://www.juki.co.jp/en/','Official English corporate site retrieved; Industrial Sewing Machinery is business line 1.','IMPORTED'),
 ('mfr-pegasus','PEGASUS CO., LTD.','pegasus','JP','https://www.pegasus.co.jp/en/','Official English site retrieved; overlock/interlock series page confirmed.','IMPORTED'),
 ('mfr-duerkopp-adler','Dürkopp Adler AG','duerkopp-adler','DE','https://www.duerkopp-adler.com/','Official site retrieved; document download area confirmed with dated PDFs.','IMPORTED'),
 ('mfr-zoje','ZOJE Sewing Technology Co., Ltd.','zoje','CN','https://www.zoje.com/','Official site retrieved (company profile only; no model-level spec pages retrieved).','IMPORTED'),
 ('mfr-brother','Brother Industries, Ltd.','brother','JP','https://www.brother.com/','Official global site retrieved; no public industrial sewing section found on the global homepage.','IMPORTED');

INSERT INTO machine_categories (id, slug, name_en, name_bn, parent_id) VALUES
 ('cat-single-lockstitch','single-needle-lockstitch','Single Needle Lockstitch','এক সূচ লকস্টিচ','cat-industrial'),
 ('cat-industrial','industrial-sewing','Industrial Sewing Machines','শিল্প সেলাই মেশিন',NULL),
 ('cat-overlock','overlock','Overlock Machine','ওভারলক মেশিন','cat-industrial'),
 ('cat-interlock','interlock','Interlock Machine','ইন্টারলক মেশিন','cat-industrial'),
 ('cat-bartack','bartack','Bartack Machine','বারটাক মেশিন','cat-industrial'),
 ('cat-pattern','pattern-sewing','Pattern Sewing Machine','প্যাটার্ন সেলাই মেশিন','cat-industrial'),
 ('cat-buttonhole','buttonhole','Buttonhole Machine','বাটনহোল মেশিন','cat-industrial'),
 ('cat-cylinder-bed','cylinder-bed','Cylinder Bed Machine','সিলিন্ডার বেড মেশিন','cat-industrial'),
 ('cat-multi-needle','multi-needle','Multi-Needle Sewing Machine','মাল্টি-নিডল মেশিন','cat-industrial'),
 ('cat-cutting','cutting','Cutting Machine','কাটিং মেশিন','cat-garment'),
 ('cat-garment','garment-machinery','Garment Manufacturing Machinery','গার্মেন্টস ম্যানুফ্যাকচারিং যন্ত্রপাতি',NULL),
 ('cat-spreading','spreading','Fabric Spreading Machine','ফ্যাব্রিক স্প্রেডিং মেশিন','cat-garment'),
 ('cat-fusing','fusing','Fusing Machine','ফিউজিং মেশিন','cat-garment'),
 ('cat-embroidery','embroidery','Embroidery Machine','এমব্রয়ডারি মেশিন','cat-garment'),
 ('cat-quilting','quilting','Quilting Machine','কুইল্টিং মেশিন','cat-garment'),
 ('cat-finishing','finishing','Ironing & Finishing Equipment','আয়রনিং ও ফিনিশিং','cat-garment');

-- Models: existence confirmed from the manufacturer's own page/news release.
INSERT INTO machine_models (id, manufacturer_id, category_id, model_number, model_family, machine_type, generation, source_url, notes, status) VALUES
 ('mdl-juki-dx01','mfr-juki','cat-single-lockstitch','DX-01','DX','1-needle lockstitch with electronic belt feed',NULL,
  'https://www.juki.co.jp/en/uploads/news/products%20/News_Release_JUKI_DX-01_EN.pdf',
  'Launch announced 2025-06-05 on juki.co.jp. Specifications not yet ingested from a service manual.','IMPORTED'),
 ('mdl-juki-lk1900c','mfr-juki','cat-bartack','LK-1900C','LK-1900','High-speed electronic bartacking system',NULL,
  'https://www.juki.co.jp/en/news/detail_001127.html',
  'Launch announced 2024-09-20 on juki.co.jp. Error-code table not yet sourced.','IMPORTED'),
 ('mdl-juki-jme01','mfr-juki',NULL,'JM-E01','JM','Multitask platform (sewing + automated handling)',NULL,
  'https://www.juki.co.jp/en/news/detail_001254.html',
  'Category mapping pending review: platform covers several machine classes.','IMPORTED'),
 ('mdl-pegasus-m900neo','mfr-pegasus','cat-overlock','M900neo','M900','Overlock series (series-level record)',NULL,
  'https://www.pegasus.co.jp/en/','Series name confirmed on official homepage. Individual model numbers inside the series not yet enumerated.','IMPORTED'),
 ('mdl-pegasus-wx600p','mfr-pegasus','cat-interlock','WX600P','WX600','Interlock/coverstitch series (series-level record)',NULL,
  'https://www.pegasus.co.jp/en/','Series name confirmed on official homepage.','IMPORTED'),
 ('mdl-pegasus-mx5100','mfr-pegasus','cat-overlock','MX5100','MX','Direct-drive overlock series (series-level record)',NULL,
  'https://www.pegasus.co.jp/en/','Series listed on official homepage; MXT is a related series.','IMPORTED'),
 ('mdl-da-3822','mfr-duerkopp-adler',NULL,'3822','3822','Special machine class (service manual published)',NULL,
  'https://www.duerkopp-adler.com/fileadmin/dag/Media/Downloads/3822/b_3822_e.pdf',
  'Service manual (EN, 11 MB) listed on the official download area, 11.12.2026. Category to be confirmed from the manual.','IMPORTED'),
 ('mdl-da-d867','mfr-duerkopp-adler',NULL,'D867',NULL,'e-con machine generation',NULL,
  'https://www.duerkopp-adler.com/fileadmin/dag/Media/Downloads/D867_e-con/7910_867702_EN_00.0.pdf',
  'Additional manual (EN) published 03.12.2026 on the official download area.','IMPORTED'),
 ('mdl-da-d887','mfr-duerkopp-adler',NULL,'D887',NULL,'e-con machine generation',NULL,
  'https://www.duerkopp-adler.com/fileadmin/dag/Media/Downloads/D887_e-con/da_d887_de-en.pdf',
  'Leaflet DE/EN published 11.12.2026 on the official download area.','IMPORTED'),
 ('mdl-da-d888','mfr-duerkopp-adler',NULL,'D888',NULL,'e-con machine generation',NULL,
  'https://www.duerkopp-adler.com/fileadmin/dag/Media/Downloads/D888_e-con/da_d888_de_en.pdf',
  'Leaflet DE/EN published 11.12.2026 on the official download area.','IMPORTED'),
 ('mdl-da-910','mfr-duerkopp-adler',NULL,'910',NULL,'Piped-pocket / automation unit',NULL,
  'https://www.duerkopp-adler.com/fileadmin/dag/Media/Downloads/910/Sewing_Field_Pattern/0791_910365_-Sew.-field_pattern.pdf',
  'Sewing-field pattern / additional manuals published 08.12.2026.','IMPORTED');

-- Documents: link-only (copyright respected). We never host or mirror these PDFs.
INSERT INTO technical_documents (id, manufacturer_id, model_id, doc_type, title, version, published_at, url, license_status, verification_status, retrieved_at) VALUES
 ('doc-da-3822-sm','mfr-duerkopp-adler','mdl-da-3822','SERVICE_MANUAL','3822 Service Manual (EN)','00.0','2026-12-11','https://www.duerkopp-adler.com/fileadmin/dag/Media/Downloads/3822/b_3822_e.pdf','LINK_ONLY','IMPORTED','2026-12-11'),
 ('doc-da-d867-am','mfr-duerkopp-adler','mdl-da-d867','ADDITIONAL_MANUAL','D867 e-con Additional Manual (EN)','00.0','2026-12-03','https://www.duerkopp-adler.com/fileadmin/dag/Media/Downloads/D867_e-con/7910_867702_EN_00.0.pdf','LINK_ONLY','IMPORTED','2026-12-11'),
 ('doc-da-d887-lf','mfr-duerkopp-adler','mdl-da-d887','LEAFLET','D887 e-con Leaflet (DE/EN)','00.0','2026-12-11','https://www.duerkopp-adler.com/fileadmin/dag/Media/Downloads/D887_e-con/da_d887_de-en.pdf','LINK_ONLY','IMPORTED','2026-12-11'),
 ('doc-da-d888-lf','mfr-duerkopp-adler','mdl-da-d888','LEAFLET','D888 e-con Leaflet (DE/EN)','00.0','2026-12-11','https://www.duerkopp-adler.com/fileadmin/dag/Media/Downloads/D888_e-con/da_d888_de_en.pdf','LINK_ONLY','IMPORTED','2026-12-11'),
 ('doc-da-910-sfp','mfr-duerkopp-adler','mdl-da-910','ADDITIONAL_MANUAL','910 Sewing Field Pattern (exchangeable clamp)','00.0','2026-12-08','https://www.duerkopp-adler.com/fileadmin/dag/Media/Downloads/910/Sewing_Field_Pattern/0791_910366_-Exchangeble_clamp.pdf','LINK_ONLY','IMPORTED','2026-12-11'),
 ('doc-juki-dx01-pr','mfr-juki','mdl-juki-dx01','CATALOG','JUKI DX-01 Launch Release (EN)',NULL,'2025-06-05','https://www.juki.co.jp/en/uploads/news/products%20/News_Release_JUKI_DX-01_EN.pdf','LINK_ONLY','IMPORTED','2026-12-11');

INSERT INTO data_sources (id, name, url, kind, cadence, enabled) VALUES
 ('src-juki','JUKI corporate / industrial','https://www.juki.co.jp/en/','OFFICIAL_SITE','daily',1),
 ('src-pegasus','PEGASUS official','https://www.pegasus.co.jp/en/machine/','OFFICIAL_SITE','weekly',1),
 ('src-duerkopp','Dürkopp Adler downloads','https://www.duerkopp-adler.com/product-catalogue/','DOC_PORTAL','daily',1),
 ('src-zoje','ZOJE official','https://www.zoje.com/','OFFICIAL_SITE','weekly',1),
 ('src-brother','Brother support','https://www.brother.com/support','DOC_PORTAL','weekly',1);

INSERT INTO source_monitoring_jobs (id, source_id, schedule, enabled) VALUES
 ('job-juki','src-juki','0 3 * * *',1),
 ('job-duerkopp','src-duerkopp','0 4 * * *',1),
 ('job-pegasus','src-pegasus','0 5 * * 1',1),
 ('job-zoje','src-zoje','0 5 * * 1',1),
 ('job-brother','src-brother','0 6 * * 1',1);
