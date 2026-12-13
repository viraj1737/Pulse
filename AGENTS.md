# Publishing PULSE updates

After each completed PULSE update, commit the files for that update and push to `origin/main`. For changes to the mobile interface, run `npm run build:ota` before committing and include the generated bundle so Pull OTA serves the new version. Verify that the pushed commit is available on GitHub before reporting completion.
