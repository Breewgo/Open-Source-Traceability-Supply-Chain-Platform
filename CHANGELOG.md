# Changelog

## [0.3.0](https://github.com/cse120-ucm/F26-CSE-407/compare/v0.2.0...v0.3.0) (2026-11-22)


### Features

* add PWA application icons ([a79af36](https://github.com/cse120-ucm/F26-CSE-407/commit/a79af368ec568c57b00780812a976dfc23d6857c))
* Add PWA Application Icons ([7bf9771](https://github.com/cse120-ucm/F26-CSE-407/commit/7bf97711c16213be63cac0dbeb6db1a931021f47))
* add QR batch scanning, trace record management, updated trace schema ([#82](https://github.com/cse120-ucm/F26-CSE-407/issues/82)) ([58cc2d5](https://github.com/cse120-ucm/F26-CSE-407/commit/58cc2d57d825cf269e97737bc9d153744289fa53))
* **admin logout:** added created_at for objectRecords.ts ([19c62e2](https://github.com/cse120-ucm/F26-CSE-407/commit/19c62e2d023daadd1064cca84167ca88722424fc))
* **admin logout:** reimplemented logout as a dropdown for the top right icon for Administrator User. ([d9cb64b](https://github.com/cse120-ucm/F26-CSE-407/commit/d9cb64b1759fb91eb6e9a1ce5cf6f3fa6b583bb2))
* **admin object page:** updated ItemTypesScreen and provided a lot of tests. Redid styling for Object data to match High Fidelity Framework. Developed QR Printing. ([9ff2f26](https://github.com/cse120-ucm/F26-CSE-407/commit/9ff2f26f59fc167253125338684b6bce10704f95))
* **admin:** updated admin page styling ([36dc0da](https://github.com/cse120-ucm/F26-CSE-407/commit/36dc0da8cae483e3c724e2c4b74c01ae2d4dda92))
* **admin:** updated test functionality for created_at new column and added the AdminHome tests. ([7e2d04f](https://github.com/cse120-ucm/F26-CSE-407/commit/7e2d04f879e838b51daa07323b92eacc89080af3))
* **auth:** add set password, forgot password and reset pages ([9e6a5af](https://github.com/cse120-ucm/F26-CSE-407/commit/9e6a5af659a094c1ce11da57bc1572212f2d4956))
* **auth:** invite employees by email and add password reset ([0a67c03](https://github.com/cse120-ucm/F26-CSE-407/commit/0a67c0395fa335968943ec1c3740778c5adae94a))
* **auth:** let admins invite employees by email, resend and cancel invites ([cd8bbc2](https://github.com/cse120-ucm/F26-CSE-407/commit/cd8bbc24b0fa4084f6c2700b87da492f9ac9f6c8))
* **auth:** show passwords while setting one ([0615e97](https://github.com/cse120-ucm/F26-CSE-407/commit/0615e97061294eedc8b51e0c6a7d445dc842712e))
* Integrated Serwist and configured PWA support ([025a33e](https://github.com/cse120-ucm/F26-CSE-407/commit/025a33e6c237b19da11da694eb796462572e3d98))
* Integrated Serwist and configured PWA support ([b005406](https://github.com/cse120-ucm/F26-CSE-407/commit/b0054064d6e27de6c570111b44f3cd678cfe1322))
* **links:** add item linking schema and backend ([9f1186e](https://github.com/cse120-ucm/F26-CSE-407/commit/9f1186e5d4b1b0c80af75aa9acad35e1c82826ab))
* **nav:** add back buttons between management screens ([1f213b6](https://github.com/cse120-ucm/F26-CSE-407/commit/1f213b69db596915902190103e639f85e2e34d51))
* **reports:** customer problem reports and employee help requests ([56eca31](https://github.com/cse120-ucm/F26-CSE-407/commit/56eca3188d91da584ef6c24fc52e80642cb79927))
* **reports:** customer problem reports and employee help requests ([d2b0581](https://github.com/cse120-ucm/F26-CSE-407/commit/d2b058121dba314aec9cf892089075a8934320e3))
* **team:** let admins remove people, keeping their scan history ([11e1bd0](https://github.com/cse120-ucm/F26-CSE-407/commit/11e1bd0a1df028d4706c59f24224398f01912250))
* **team:** view and search users ([21ed980](https://github.com/cse120-ucm/F26-CSE-407/commit/21ed98047b1839673b54d8e6e76b1ae01597d005))
* **team:** view and search users ([774c627](https://github.com/cse120-ucm/F26-CSE-407/commit/774c627a63a632b6de60ca83090e93d05613b063))
* **trace data:** created trace data screen for admin page, functions unimplemented ([567015f](https://github.com/cse120-ucm/F26-CSE-407/commit/567015f31a411d9d50e38675c42369db5526cdf5))


### Bug Fixes

* add missing esbuild dependency ([df701cc](https://github.com/cse120-ucm/F26-CSE-407/commit/df701cc06d50964580d731b938ac5db4478bb4eb))
* **auth:** only show the set-password form for a link Supabase verified ([67a713b](https://github.com/cse120-ucm/F26-CSE-407/commit/67a713be9eb8f557b694d5f151d1860726dcd5d4))
* **auth:** only show the set-password form for a link Supabase verified ([a144e24](https://github.com/cse120-ucm/F26-CSE-407/commit/a144e24e220eb94e91715dce72692ed7194c3368))
* fixed camera permission request issues ([f7e91ff](https://github.com/cse120-ucm/F26-CSE-407/commit/f7e91ffaa35733b6d9372576304123eaea59d04a))
* fixed camera permissions issues ([d98be24](https://github.com/cse120-ucm/F26-CSE-407/commit/d98be24c3c54f182dff62518e42a8315a1b2bea1))
* **invites:** only delete an account this request created ([0a178b5](https://github.com/cse120-ucm/F26-CSE-407/commit/0a178b5e84bae584988aa8d0098826ddf9126a88))
* **invites:** only delete an account this request created ([2044e00](https://github.com/cse120-ucm/F26-CSE-407/commit/2044e00058df230317f99c10d06c8ce0e7290214))
* **reports:** filter inbox in the database, server-only report writer, scoped help items, keep scanner type ([84f5d38](https://github.com/cse120-ucm/F26-CSE-407/commit/84f5d38c5fed66cfbb623dbcf76acaf54f1e451a))
* **reports:** merge main, adapt help to batch scanning, apply review fixes ([77e2848](https://github.com/cse120-ucm/F26-CSE-407/commit/77e28487f395cf5639c3d7c3662fe5da181dde8b))
* **team:** block removed admins, keep invites and removals consistent, backfill emails ([a15ff3d](https://github.com/cse120-ucm/F26-CSE-407/commit/a15ff3d24dd9353ba10377d23d04c89f04a83a77))

## [0.2.0](https://github.com/cse120-ucm/F26-CSE-407/compare/v0.1.0...v0.2.0) (2026-11-04)


### Features

* add Supabase client and env template ([6ee4044](https://github.com/cse120-ucm/F26-CSE-407/commit/6ee40448cf16dd07e9760f63be784b48d3c733c3))
* added employee page and their components. very simple implementation ([2fd445c](https://github.com/cse120-ucm/F26-CSE-407/commit/2fd445c38dd59401e4177c255e1d906b2ee084be))
* added form handling for login page, redirects to /employee on submission regardless of information. Created TODO for authentication. ([9ee9ba6](https://github.com/cse120-ucm/F26-CSE-407/commit/9ee9ba65ae31d60fa27f0a463f6da49918b3f03f))
* Added IndexedDB offline storage with function to add traces. ([68f1a8a](https://github.com/cse120-ucm/F26-CSE-407/commit/68f1a8a653c1eae51f17303e015e91240eb3c46a))
* added Login page with styling ([30ea281](https://github.com/cse120-ucm/F26-CSE-407/commit/30ea281a1528c6421151a5ac649759554cd7407e))
* added Next.js directory containing all the files. Runs properly, fresh install. ([d7a6637](https://github.com/cse120-ucm/F26-CSE-407/commit/d7a6637e3720532b74bc0a6f1bdf20e6c0bf9194))
* **admin:** add form builder for item types ([852f40c](https://github.com/cse120-ucm/F26-CSE-407/commit/852f40c232648443da042f7517806f3d3cc15122))
* **admin:** add form builder pages with live preview ([fd62996](https://github.com/cse120-ucm/F26-CSE-407/commit/fd62996bfc7287b5c678416fa9a35ee26033e93a))
* **admin:** link the form builder from the admin home ([88339a0](https://github.com/cse120-ucm/F26-CSE-407/commit/88339a063b2feaeb01c7461c1bb44fde88fff35b))
* **admin:** list recent scans with Supabase Realtime ([450fd97](https://github.com/cse120-ucm/F26-CSE-407/commit/450fd97f646a0f89dfd3264e8f9f7cffc8451b00))
* **admin:** print an item's QR code from recent scans ([aa901b5](https://github.com/cse120-ucm/F26-CSE-407/commit/aa901b53d0f37564ef2a2d548acac067349fe1e7))
* **admin:** save, edit and delete item types and their fields ([5617fc1](https://github.com/cse120-ucm/F26-CSE-407/commit/5617fc1d3202fc0cc5542c340edd37adbdf5e3c0))
* **auth:** add login page and role-based route guard ([20e6b07](https://github.com/cse120-ucm/F26-CSE-407/commit/20e6b0733877dfaf5212b89160d7eadc589849a7))
* **auth:** add session handling with offline profile cache ([1f20423](https://github.com/cse120-ucm/F26-CSE-407/commit/1f20423dba0893526b331e5444851be83be1a8f2))
* built the ButtonMobile.tsx from our Figma High Fidelity as a test for our CSS file, works well. ([6d6d02f](https://github.com/cse120-ucm/F26-CSE-407/commit/6d6d02f4da2b77fe08797ea59349404025b26945))
* **db:** add scans table, RLS, Realtime and public trace_item() ([08dddcc](https://github.com/cse120-ucm/F26-CSE-407/commit/08dddcc87657a467fb373aa743b4ab477d9b5b3c))
* **db:** add scans table, Supabase login with roles, and seeded test bin ([f2fd824](https://github.com/cse120-ucm/F26-CSE-407/commit/f2fd82422a1b134a10b8fa1c65e0f78a4d2a88dd))
* **employee:** add Expo QR scanning and unique bin countin ([2556254](https://github.com/cse120-ucm/F26-CSE-407/commit/2556254bcda55fddf7b4c36e4aee5b62d189c788))
* **employee:** save scans on Proceed, add manual entry, history and logout ([5d3e55b](https://github.com/cse120-ucm/F26-CSE-407/commit/5d3e55b4f25d951358bb925a0b4b7d3aa47c4fc6))
* **expo-camera:** added QR scanning and able to scan multiple at once. ([0abd748](https://github.com/cse120-ucm/F26-CSE-407/commit/0abd74833a4f7f72ac735fa437629fb28a13f8cf))
* Implemented traceability map from previous prototype ([2f9856b](https://github.com/cse120-ucm/F26-CSE-407/commit/2f9856b212795ca899f017b9c921509085bc821b))
* **items:** register items and generate printable QR codes ([ff0444f](https://github.com/cse120-ucm/F26-CSE-407/commit/ff0444fbd66cb8e83adc50027c254e1182d6952c))
* **offline:** queue scans in IndexedDB and sync them to Supabase without duplicates ([6a80a24](https://github.com/cse120-ucm/F26-CSE-407/commit/6a80a2429e7d567b59ba793febdd7f61348a0658))
* Traceability and linking items ([7b4e54f](https://github.com/cse120-ucm/F26-CSE-407/commit/7b4e54f27ca97272ad54126064eb28aa8ab3558a))
* **trace:** load the consumer page from trace_item() instead of hard-coded data ([34b22d6](https://github.com/cse120-ucm/F26-CSE-407/commit/34b22d6ad045d2443c724fbb313a6af44fe85420))
* wire the walking skeleton and add item registration and QR labels ([07a66fb](https://github.com/cse120-ucm/F26-CSE-407/commit/07a66fb176b68d780bbd6efae922b03647ea4df9))


### Bug Fixes

* **admin:** keep the dark mode removal from [#60](https://github.com/cse120-ucm/F26-CSE-407/issues/60) on the form builder ([a26e928](https://github.com/cse120-ucm/F26-CSE-407/commit/a26e9284a4483d4e74e51fa600cbe7c9d4de0f6d))
* **admin:** save item types atomically, block reserved field names and case-insensitive duplicates ([72d52f0](https://github.com/cse120-ucm/F26-CSE-407/commit/72d52f0207e8a5b37187b52d5dde68b467573878))
* **auth:** create the Supabase client in the browser for the login form ([8ca278d](https://github.com/cse120-ucm/F26-CSE-407/commit/8ca278d8633b0a4bb45de3c74f8500d59d772ae3))
* **auth:** sign in with Supabase on the login page and protect app pages ([1202c28](https://github.com/cse120-ucm/F26-CSE-407/commit/1202c28344e6602579740555e638099cacdc9018))
* **offline:** keep scans per user, record scan time and make Proceed retries safe ([e7733b5](https://github.com/cse120-ucm/F26-CSE-407/commit/e7733b5ac71aac9179b41cbc5fd8bf3c2060d7c2))
* unintended "dark mode" removed ([9157389](https://github.com/cse120-ucm/F26-CSE-407/commit/9157389b7753f84d1f4ca5c8c05fb0d5e4be1e16))
* unintended "dark mode" removed ([4b0db79](https://github.com/cse120-ucm/F26-CSE-407/commit/4b0db79937bf5e2a02b35f2e2281c86e1e8f2135))
* wait for printing to finish and accept QR links without https ([d02c468](https://github.com/cse120-ucm/F26-CSE-407/commit/d02c4688b36b4b497dff65c5b39cce1744998db3))
