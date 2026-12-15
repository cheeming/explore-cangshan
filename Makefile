setup:
	npm ci

prepare:
	npm run prepare:elevation
	npm run prepare:map
	npm run prepare:contours
	npm run prepare:routing

contours:
	npm run prepare:contours

refresh-data:
	npm run prepare:elevation -- --refresh
	npm run prepare:map
	npm run prepare:contours
	npm run prepare:routing -- --refresh

hack:
	npm run dev

build:
	npm run build

publish: build publish_only

publish_only:
	aws s3 sync dist/ s3://www.cheeming.com/cangshan/ --acl public-read --delete
