prepare:
	npm run prepare:pois
	npm run prepare:fonts
	npm run prepare:map

build:
	npm run build

publish: build publish_only

publish_only:
	aws s3 sync dist/ s3://www.cheeming.com/cangshan/ --acl public-read --delete
