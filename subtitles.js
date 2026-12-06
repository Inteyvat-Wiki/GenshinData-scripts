const { exportData } = require('./extract/global');
// Export the table inputs only. Wiki event placement is not part of this command.
exportData('tasksubtitles', require('./extract/extractTaskSubtitles'), false, false, ['CHS', 'EN']);
