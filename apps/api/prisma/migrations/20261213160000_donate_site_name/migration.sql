-- Optional public site name. Null keeps the previous donate-page title.
ALTER TABLE "DonatePage" ADD COLUMN "siteName" TEXT;
