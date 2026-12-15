package forum

// An offline upgrade fills this map once with the board of each old root.
// No body, title or wallet is copied from the original journal.
var legacy = map[int]string{}
