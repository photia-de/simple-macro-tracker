# The Simple Macro Tracker

A self-hosted progressive web app for tracking calories and macros, built with AI assistance. It supports multiple user accounts, barcode scanning, food search, favorites, weekly totals, and Apple Health imports. The interface is available in English and German.

## Install MacroTracker

You need hosting with HTTPS, PHP 8.3 or later, a MySQL or MariaDB database, and a terminal or SSH access. PHP needs the PDO MySQL, cURL, and zlib extensions. Your database user needs permission to create tables and read, insert, update, and delete rows. The app files are ready to upload.

1. **Create a database.** In your hosting control panel, create an empty MySQL or MariaDB database and assign a database user to it. Keep the database host, database name, username, and password handy. Your hosting provider lists the database host in the database settings.
2. **Upload the app.** On GitHub, select **Code → Download ZIP** and unzip the download. Open `public/macrotracker/` and upload everything inside it to the web folder you want to use. Include the hidden file `private/.htaccess`. For example, to use `https://example.com/macros/`, create a folder named `macros` inside your site's web root and upload the files there. To use the site root, upload them directly into the web root.
3. **Check that the private folder is protected.** In a browser, open your app URL followed by `private/config.example.php`, for example `https://example.com/macros/private/config.example.php`. The server must deny the request. On Apache, the included `.htaccess` should produce HTTP 403. If the file opens or you see a successful blank page, ask your host to block all web access to `private/` before adding your database details. Nginx requires a server rule, such as `location ^~ /macros/private/ { deny all; }` for the example URL. Use `/private/` in that rule for an installation at the site root.
4. **Create your configuration.** In the uploaded `private/` folder, copy `config.example.php` to `config.php` and open the copy in a text editor. Replace the four database placeholders with the details from step 1. Set `public_url` to the full HTTPS address where you uploaded the app. Use the folder URL, such as `https://example.com/macros/`. Keep the quotes around each value. If a value contains a single quote or a backslash, escape it as `\'` or `\\` inside the PHP string.

   ```php
   <?php
   return [
       'dsn' => 'mysql:host=DB-HOST;dbname=DB-NAME;charset=utf8mb4',
       'db_user' => 'DB-USERNAME',
       'db_password' => 'DB-PASSWORD',
       'public_url' => 'https://example.com/macros/',
   ];
   ```

5. **Create your first account.** Open your hosting terminal or connect through SSH. Use `cd` to enter the app's uploaded `private/` folder. If your web root is named `public_html` and you uploaded the app to `macros`, the commands are as follows.

   ```sh
   cd public_html/macros/private
   php account.php new "Example User"
   ```

   Adjust the folder path for your hosting setup and replace `Example User` with your preferred account name. The command creates the account and prints a private sign-in link. Open the link in your browser. Keep this link private because it grants access to the account. If your host uses a different command for PHP 8.3 or later, use the command listed in its documentation.

### Accounts and the home screen

- Run `php account.php new "Another User"` from the same folder to create a separate account. Each user gets their own link, diary, and favorites.
- Run `php account.php rotate "Example User"` with the exact account name to replace its sign-in link. The old link and active sessions for that account are revoked. The account data is kept.
- On an iPhone, open the app in Safari, tap **Share → Add to Home Screen**, then open MacroTracker from its icon. If it asks you to sign in, paste your personal access link into the app.
- To update an installation, upload the new app files into the same folder and keep your existing `private/config.php` and database. MacroTracker creates its account and session tables as needed.

## Language

MacroTracker uses the browser's preferred language when a matching language file is available and falls back to English. In **Settings → Language**, you can select a language or return to the browser default. The app ships with `lang/en.json` and `lang/de.json`. To add a translation, copy `en.json` in that folder, name it with the language code, and translate the values while keeping the keys and placeholders unchanged.

## Import and export

The Apple Health importer reads a ZIP export or `export.xml` on your device. Choose a date range and review the available nutrition totals before saving. Importing the same dates again updates their imported totals. CSV export includes logged, planned, and imported daily totals.

## Data sources and libraries

Branded foods and barcodes use [Open Food Facts](https://world.openfoodfacts.org/). Generic foods also use the German Bundeslebensmittelschlüssel (BLS). BLS food names are in German.

The bundled BLS reference data contains German food names and five nutrient values per 100 g of edible portion. Source: Max Rubner-Institut (2025), Bundeslebensmittelschlüssel (BLS), version 4.0. [Dataset and DOI](https://doi.org/10.25826/Data20251217-134202-0) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

### Third-party libraries

Keep the applicable license and copyright notices with the libraries when redistributing the app.

| Component | License | Notices |
| --- | --- | --- |
| `fflate` | MIT | [fflate license](public/macrotracker/vendor/fflate.LICENSE.txt) |
| `@zxing/browser` | MIT | [ZXing Browser license](public/macrotracker/vendor/zxing-browser.LICENSE.txt) |
| `@zxing/library` (included in the scanner bundle) | Apache 2.0 | [ZXing Library license and `jai-imageio` notice](public/macrotracker/vendor/zxing-library.LICENSE.txt) |
| `ts-custom-error` (included in the scanner bundle) | MIT | [ts-custom-error license](public/macrotracker/vendor/ts-custom-error.LICENSE.txt) |
| `@zxing/text-encoding` (optional ZXing dependency) | Unlicense or Apache 2.0 | [ZXing Text Encoding license](public/macrotracker/vendor/zxing-text-encoding.LICENSE.txt) |
| Lucide icons | ISC, with MIT for icons derived from Feather | [Lucide and Feather licenses](public/macrotracker/vendor/icons.LICENSE.txt) |
