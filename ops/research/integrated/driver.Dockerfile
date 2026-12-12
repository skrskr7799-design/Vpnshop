
FROM application-build AS fixture
WORKDIR /app/apps/api
RUN ./node_modules/.bin/tsup src/test/rte08.ts --format esm --out-dir /fixture
FROM application AS driver
COPY --from=fixture /fixture/rte08.js /app/rte08.js
CMD ["node","rte08.js"]
