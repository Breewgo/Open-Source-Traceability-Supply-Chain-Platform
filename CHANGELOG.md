# Changelog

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
