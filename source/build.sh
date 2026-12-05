# Builds the site files in the repository root from this folder.
# Usage (inside source/): npm install && npm run build
set -e
cd "$(dirname "$0")"
npx esbuild app.js --bundle --format=esm --minify --target=es2020 --alias:fbshim=./fb-real.js --outfile=../app.js
cp index.html ../index.html
echo "Built ../app.js and ../index.html"
