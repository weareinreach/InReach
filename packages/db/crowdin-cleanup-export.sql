-- Run this against each of prod / dev / local in pgAdmin's Query Tool, then export the result grid to CSV
-- (e.g. prod.csv / dev.csv / local.csv). One row per (entity, attached string) pair - an entity with
-- several phones/emails/websites appears on several rows, each repeating its own published/deleted/reason.
-- Read-only. Makes no changes to any database.

-- Organization: own description, plus org-owned phone/email/website descriptions
SELECT 'Organization' AS entity_type, o.id AS entity_id, o.slug AS entity_label, NULL AS parent_id,
       o.published, o.deleted, o."unpublishedReason" AS reason,
       'description' AS slot, tk."ns" AS tk_ns, tk."key" AS tk_key, tk."text" AS tk_text,
       tk."crowdinId" AS tk_crowdin_id, tk."active" AS tk_active
FROM "Organization" o
LEFT JOIN "FreeText" ft ON ft.id = o."descriptionId"
LEFT JOIN "TranslationKey" tk ON tk."key" = ft."key" AND tk."ns" = ft."ns"

UNION ALL
SELECT 'Organization', o.id, o.slug, NULL, o.published, o.deleted, o."unpublishedReason",
       'phone.description', tk."ns", tk."key", tk."text", tk."crowdinId", tk."active"
FROM "Organization" o
JOIN "OrganizationPhone" op ON op."organizationId" = o.id
JOIN "OrgPhone" ph ON ph.id = op."phoneId"
LEFT JOIN "FreeText" ft ON ft.id = ph."descriptionId"
LEFT JOIN "TranslationKey" tk ON tk."key" = ft."key" AND tk."ns" = ft."ns"

UNION ALL
SELECT 'Organization', o.id, o.slug, NULL, o.published, o.deleted, o."unpublishedReason",
       'email.description', tk."ns", tk."key", tk."text", tk."crowdinId", tk."active"
FROM "Organization" o
JOIN "OrganizationEmail" oe ON oe."organizationId" = o.id
JOIN "OrgEmail" em ON em.id = oe."orgEmailId"
LEFT JOIN "FreeText" ft ON ft.id = em."descriptionId"
LEFT JOIN "TranslationKey" tk ON tk."key" = ft."key" AND tk."ns" = ft."ns"

UNION ALL
SELECT 'Organization', o.id, o.slug, NULL, o.published, o.deleted, o."unpublishedReason",
       'website.description', tk."ns", tk."key", tk."text", tk."crowdinId", tk."active"
FROM "Organization" o
JOIN "OrgWebsite" w ON w."organizationId" = o.id
LEFT JOIN "FreeText" ft ON ft.id = w."descriptionId"
LEFT JOIN "TranslationKey" tk ON tk."key" = ft."key" AND tk."ns" = ft."ns"

-- OrgLocation: own description, plus location-linked phone/email/website descriptions
UNION ALL
SELECT 'OrgLocation', l.id, COALESCE(l.name, l.id), l."orgId", l.published, l.deleted, NULL,
       'description', tk."ns", tk."key", tk."text", tk."crowdinId", tk."active"
FROM "OrgLocation" l
LEFT JOIN "FreeText" ft ON ft.id = l."descriptionId"
LEFT JOIN "TranslationKey" tk ON tk."key" = ft."key" AND tk."ns" = ft."ns"

UNION ALL
SELECT 'OrgLocation', l.id, COALESCE(l.name, l.id), l."orgId", l.published, l.deleted, NULL,
       'phone.description', tk."ns", tk."key", tk."text", tk."crowdinId", tk."active"
FROM "OrgLocation" l
JOIN "OrgLocationPhone" lp ON lp."orgLocationId" = l.id
JOIN "OrgPhone" ph ON ph.id = lp."phoneId"
LEFT JOIN "FreeText" ft ON ft.id = ph."descriptionId"
LEFT JOIN "TranslationKey" tk ON tk."key" = ft."key" AND tk."ns" = ft."ns"

UNION ALL
SELECT 'OrgLocation', l.id, COALESCE(l.name, l.id), l."orgId", l.published, l.deleted, NULL,
       'email.description', tk."ns", tk."key", tk."text", tk."crowdinId", tk."active"
FROM "OrgLocation" l
JOIN "OrgLocationEmail" le ON le."orgLocationId" = l.id
JOIN "OrgEmail" em ON em.id = le."orgEmailId"
LEFT JOIN "FreeText" ft ON ft.id = em."descriptionId"
LEFT JOIN "TranslationKey" tk ON tk."key" = ft."key" AND tk."ns" = ft."ns"

UNION ALL
SELECT 'OrgLocation', l.id, COALESCE(l.name, l.id), l."orgId", l.published, l.deleted, NULL,
       'website.description', tk."ns", tk."key", tk."text", tk."crowdinId", tk."active"
FROM "OrgLocation" l
JOIN "OrgLocationWebsite" lw ON lw."orgLocationId" = l.id
JOIN "OrgWebsite" w ON w.id = lw."orgWebsiteId"
LEFT JOIN "FreeText" ft ON ft.id = w."descriptionId"
LEFT JOIN "TranslationKey" tk ON tk."key" = ft."key" AND tk."ns" = ft."ns"

-- OrgService: own description + serviceName, plus service-linked phone/email/website descriptions
UNION ALL
SELECT 'OrgService', s.id, COALESCE(s."legacyName", s.id), s."organizationId", s.published, s.deleted, NULL,
       'description', tk."ns", tk."key", tk."text", tk."crowdinId", tk."active"
FROM "OrgService" s
LEFT JOIN "FreeText" ft ON ft.id = s."descriptionId"
LEFT JOIN "TranslationKey" tk ON tk."key" = ft."key" AND tk."ns" = ft."ns"

UNION ALL
SELECT 'OrgService', s.id, COALESCE(s."legacyName", s.id), s."organizationId", s.published, s.deleted, NULL,
       'serviceName', tk."ns", tk."key", tk."text", tk."crowdinId", tk."active"
FROM "OrgService" s
LEFT JOIN "FreeText" ft ON ft.id = s."serviceNameId"
LEFT JOIN "TranslationKey" tk ON tk."key" = ft."key" AND tk."ns" = ft."ns"

UNION ALL
SELECT 'OrgService', s.id, COALESCE(s."legacyName", s.id), s."organizationId", s.published, s.deleted, NULL,
       'phone.description', tk."ns", tk."key", tk."text", tk."crowdinId", tk."active"
FROM "OrgService" s
JOIN "OrgServicePhone" sp ON sp."serviceId" = s.id
JOIN "OrgPhone" ph ON ph.id = sp."orgPhoneId"
LEFT JOIN "FreeText" ft ON ft.id = ph."descriptionId"
LEFT JOIN "TranslationKey" tk ON tk."key" = ft."key" AND tk."ns" = ft."ns"

UNION ALL
SELECT 'OrgService', s.id, COALESCE(s."legacyName", s.id), s."organizationId", s.published, s.deleted, NULL,
       'email.description', tk."ns", tk."key", tk."text", tk."crowdinId", tk."active"
FROM "OrgService" s
JOIN "OrgServiceEmail" se ON se."serviceId" = s.id
JOIN "OrgEmail" em ON em.id = se."orgEmailId"
LEFT JOIN "FreeText" ft ON ft.id = em."descriptionId"
LEFT JOIN "TranslationKey" tk ON tk."key" = ft."key" AND tk."ns" = ft."ns"

UNION ALL
SELECT 'OrgService', s.id, COALESCE(s."legacyName", s.id), s."organizationId", s.published, s.deleted, NULL,
       'website.description', tk."ns", tk."key", tk."text", tk."crowdinId", tk."active"
FROM "OrgService" s
JOIN "OrgServiceWebsite" sw ON sw."serviceId" = s.id
JOIN "OrgWebsite" w ON w.id = sw."orgWebsiteId"
LEFT JOIN "FreeText" ft ON ft.id = w."descriptionId"
LEFT JOIN "TranslationKey" tk ON tk."key" = ft."key" AND tk."ns" = ft."ns"
;
