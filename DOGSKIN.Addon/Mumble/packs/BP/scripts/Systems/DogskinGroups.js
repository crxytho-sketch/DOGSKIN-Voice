// DOGSKIN voice groups.
//  - Only operators (admins) create and manage groups (group menu item, group mic, or /dogskin:groups):
//    add anyone, kick anyone, pick the leader, delete the group.
//  - Admins always carry a group mic. Everyone else gets one when an admin adds them to a group and loses it
//    when they are kicked / leave / the group is deleted (see DogskinMic.MaintainItems).
//  - Members talk to the group with the group mic item; the group hears them anywhere in the world.
//  - A player is in at most one group. Up to 8 groups (one voice-server bitmask bit each).
import { world } from "@minecraft/server";
import { ModalFormData } from "@minecraft/server-ui";
import { GREEN, RED, KIND, Menu, T, Icon } from "./DogskinUi";
import { SetName } from "./DogskinVolume";
const STORE_KEY = "dogskin:groups";
const MAX_GROUPS = 8;
const Short = (t, max = 14) => t.length > max ? t.slice(0, max - 1) + "…" : t;
export function GroupBit(group) {
    return 0x0100 << group.id;
}
export function IsOperator(player) {
    try {
        const p = player;
        if (p.playerPermissionLevel === 2)
            return true; // PlayerPermissionLevel.Operator
        if (typeof p.commandPermissionLevel === "number" && p.commandPermissionLevel >= 1)
            return true;
    }
    catch {
        //Do Nothing
    }
    return false;
}
export class DogskinGroups {
    _cache;
    // ---------------------------------------------------------------- storage
    All() {
        if (this._cache)
            return this._cache;
        try {
            const raw = world.getDynamicProperty(STORE_KEY);
            const parsed = typeof raw === "string" ? JSON.parse(raw) : [];
            this._cache = Array.isArray(parsed) ? parsed : [];
        }
        catch {
            this._cache = [];
        }
        return this._cache;
    }
    Save() {
        world.setDynamicProperty(STORE_KEY, JSON.stringify(this.All()));
    }
    Of(playerId) {
        return this.All().find(g => g.members.includes(playerId));
    }
    CanManage(player, _group) {
        return IsOperator(player);
    }
    Create(leader, name) {
        const used = new Set(this.All().map(g => g.id));
        let id = 0;
        while (used.has(id) && id < MAX_GROUPS)
            id++;
        if (id >= MAX_GROUPS)
            return undefined;
        this.RemoveFromAll(leader.id);
        const group = { id, name, leader: leader.id, members: [leader.id], names: { [leader.id]: leader.name } };
        this.All().push(group);
        this.Save();
        return group;
    }
    RemoveFromAll(playerId) {
        for (const g of this.All())
            g.members = g.members.filter(m => m !== playerId);
        this._cache = this.All().filter(g => g.members.length > 0);
        for (const g of this._cache)
            if (!g.members.includes(g.leader))
                g.leader = g.members[0];
    }
    Add(group, player) {
        this.RemoveFromAll(player.id);
        const live = this.All().find(g => g.id === group.id);
        if (!live)
            return;
        live.members.push(player.id);
        live.names[player.id] = player.name;
        this.Save();
    }
    Kick(group, playerId) {
        const live = this.All().find(g => g.id === group.id);
        if (!live)
            return;
        live.members = live.members.filter(m => m !== playerId);
        if (live.members.length === 0)
            this._cache = this.All().filter(g => g.id !== live.id);
        else if (!live.members.includes(live.leader))
            live.leader = live.members[0];
        this.Save();
    }
    Delete(group) {
        this._cache = this.All().filter(g => g.id !== group.id);
        this.Save();
    }
    static NameOf(group, playerId) {
        const online = world.getAllPlayers().find(p => p.id === playerId);
        return online?.name ?? group.names[playerId] ?? "?";
    }
    /** The name a player set for themself, without colours; "" = only the gamertag. */
    static Nick(player) {
        return SetName(player).replace(/§./g, "").trim();
    }
    /** The set name of a member, remembered for when they are offline. */
    static NickOf(group, playerId) {
        const online = world.getAllPlayers().find(p => p.id === playerId);
        return online ? DogskinGroups.Nick(online) : group.nicks?.[playerId] ?? "";
    }
    /** Two lines for a button: the set name, then the gamertag and a remark. */
    static Lines(nick, name, more = "") {
        const small = [nick ? name : "", more].filter(t => t).join(" · ");
        return (nick || name) + (small ? "\n§8" + small : "");
    }
    /** Remembers the set names of the members who are online now. */
    KeepNicks(group) {
        const nicks = {};
        for (const m of group.members) {
            const n = DogskinGroups.NickOf(group, m);
            if (n)
                nicks[m] = n;
        }
        if (JSON.stringify(nicks) === JSON.stringify(group.nicks ?? {}))
            return;
        group.nicks = nicks;
        this.Save();
    }
    // ---------------------------------------------------------------- menus
    static Members(group) {
        return group.members.map(m => {
            const nick = DogskinGroups.NickOf(group, m), name = DogskinGroups.NameOf(group, m);
            return (m === group.leader ? "§6★ §r" : "• ") + (nick ? `${nick}\n   (${name})` : name);
        }).join("\n");
    }
    /** Operator menu: list groups, create a group. */
    async ShowMainMenu(player) {
        if (!IsOperator(player))
            return this.ShowMyGroup(player);
        const groups = this.All(), room = groups.length < MAX_GROUPS;
        const menu = new Menu(KIND.groups, "กลุ่มเสียง").Text(1, groups.length ? `กลุ่มทั้งหมด (${groups.length})` : "ยังไม่มีกลุ่ม");
        for (const g of groups)
            menu.Add(1, `${g.name}\n§8${g.members.length} คน · หัวหน้า ${Short(DogskinGroups.NickOf(g, g.leader) || DogskinGroups.NameOf(g, g.leader))}`, Icon("group"), () => this.ShowGroup(player, g));
        if (room)
            menu.Add(1, GREEN + "สร้างกลุ่มใหม่", Icon("plus_w"), () => this.ShowCreate(player));
        menu.Text(2, room ? `สร้างได้อีก ${MAX_GROUPS - groups.length} กลุ่ม` : `ครบ ${MAX_GROUPS} กลุ่มแล้ว\nลบกลุ่มเก่าก่อนถึงจะสร้างใหม่ได้`);
        if (room)
            menu.Add(2, GREEN + "สร้างกลุ่มใหม่", Icon("plus_w"), () => this.ShowCreate(player));
        return menu.Show(player);
    }
    async ShowCreate(player) {
        const count = this.All().length;
        const nameRes = await new ModalFormData()
            .title(T("สร้างกลุ่มเสียง"))
            .textField("ชื่อกลุ่ม", "เช่น ทีมแดง", { defaultValue: `กลุ่ม ${count + 1}` })
            .submitButton("สร้างกลุ่ม")
            .show(player);
        if (nameRes.canceled || !nameRes.formValues)
            return this.ShowMainMenu(player);
        const typed = nameRes.formValues.find(v => typeof v === "string");
        const name = String(typed ?? "").trim().slice(0, 24) || `กลุ่ม ${count + 1}`;
        const created = this.Create(player, name);
        if (created)
            await this.ShowGroup(player, created);
    }
    /** Menu for the player's own group (from sneaking + using the group mic). */
    async ShowMyGroup(player) {
        const group = this.Of(player.id);
        if (!group) {
            if (IsOperator(player))
                return this.ShowMainMenu(player);
            return new Menu(KIND.mine, "กลุ่มเสียง").Text(1, "คุณยังไม่ได้อยู่ในกลุ่มเสียง").Text(2, "คุณยังไม่ได้อยู่ในกลุ่มเสียง")
                .Add(1, "ปิด", Icon("back"), () => undefined).Show(player);
        }
        if (this.CanManage(player, group))
            return this.ShowGroup(player, group);
        this.KeepNicks(group);
        return new Menu(KIND.mine, group.name)
            .Text(1, `สมาชิก (${group.members.length})\n${DogskinGroups.Members(group)}`)
            .Text(2, `ออกจาก ${group.name}?\nจะคุยกับกลุ่มนี้ไม่ได้อีก`)
            .Add(2, RED + "ออกจากกลุ่ม", Icon("leave_w"), () => this.Kick(group, player.id))
            .Show(player);
    }
    /** One group, five pages: members, add, kick, leader, delete. */
    async ShowGroup(player, group) {
        const live = this.All().find(g => g.id === group.id);
        if (!live || !this.CanManage(player, live))
            return;
        this.KeepNicks(live);
        const again = () => this.All().some(g => g.id === live.id) ? this.ShowGroup(player, live) : this.ShowMainMenu(player);
        const others = world.getAllPlayers().filter(p => !live.members.includes(p.id));
        const menu = new Menu(KIND.group, live.name)
            .Text(1, `สมาชิก (${live.members.length})\n${DogskinGroups.Members(live)}`)
            .Add(1, "ดูกลุ่มทั้งหมด", Icon("back"), () => this.ShowMainMenu(player));
        if (live.members.includes(player.id))
            menu.Add(1, RED + (live.members.length > 1 ? "ออกจากกลุ่ม" : "ออกจากกลุ่ม\n(คนสุดท้าย กลุ่มจะหายไป)"), Icon("leave_w"), () => {
                this.Kick(live, player.id);
                return this.ShowMainMenu(player);
            });
        menu.Text(2, others.length ? "กดชื่อเพื่อดึงเข้ากลุ่ม" : "ทุกคนที่ออนไลน์อยู่ในกลุ่มนี้แล้ว");
        for (const c of others) {
            const now = this.Of(c.id);
            menu.Add(2, DogskinGroups.Lines(DogskinGroups.Nick(c), c.name, now ? `อยู่ ${Short(now.name, 12)}` : ""), Icon("person"), () => {
                if (c.isValid)
                    this.Add(live, c);
                return again();
            });
        }
        menu.Text(3, "กดชื่อเพื่อเตะออกจากกลุ่ม");
        for (const m of live.members)
            menu.Add(3, DogskinGroups.Lines(DogskinGroups.NickOf(live, m), DogskinGroups.NameOf(live, m)), Icon("person"), () => {
                this.Kick(live, m);
                return again();
            });
        menu.Text(4, "กดชื่อเพื่อตั้งเป็นหัวหน้า");
        for (const m of live.members) {
            const lead = m === live.leader;
            menu.Add(4, DogskinGroups.Lines(DogskinGroups.NickOf(live, m), DogskinGroups.NameOf(live, m), lead ? "หัวหน้า" : ""), Icon(lead ? "star" : "person"), () => {
                const g = this.All().find(x => x.id === live.id);
                if (g?.members.includes(m)) {
                    g.leader = m;
                    this.Save();
                }
                return again();
            });
        }
        menu.Text(5, `ลบ ${live.name}?\nทุกคนจะหลุดจากกลุ่มนี้`)
            .Add(5, RED + "ลบกลุ่มนี้", Icon("trash_w"), () => {
                this.Delete(live);
                return this.ShowMainMenu(player);
            });
        return menu.Show(player);
    }
}
